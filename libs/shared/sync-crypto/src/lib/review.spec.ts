import {
    acceptHead,
    acceptManifestRecords,
    createRecoveryKit,
    createSigningRotation,
    decryptCheckpoint,
    encryptCheckpoint,
    fromHex,
    generateSigningKeyPair,
    hash512,
    headHash,
    normalizeServerAddress,
    QUARANTINE_MS,
    randomBytes,
    signDeletionAction,
    signManifest,
    signRecord,
    transitionVault,
    verifyRecoveryChain,
    verifySigningRotation,
} from '../index';

describe('unicode path normalisation', () => {
    it('percent-encodes Arabic as UTF-8 bytes, raw or encoded identically', () => {
        const raw = normalizeServerAddress('http://example.com/سلام');
        const encoded = normalizeServerAddress(
            'http://example.com/%D8%B3%D9%84%D8%A7%D9%85'
        );
        expect(raw).toBe('example.com/%D8%B3%D9%84%D8%A7%D9%85');
        expect(encoded).toBe(raw);
    });
    it('percent-encodes CJK and astral characters as UTF-8 bytes', () => {
        expect(normalizeServerAddress('http://example.com/中文')).toBe(
            'example.com/%E4%B8%AD%E6%96%87'
        );
        expect(normalizeServerAddress('http://example.com/😀')).toBe(
            'example.com/%F0%9F%98%80'
        );
    });
    it('NFC: combining and precomposed forms share one identity', () => {
        const precomposed = normalizeServerAddress('http://example.com/café');
        const combining = normalizeServerAddress(
            'http://example.com/café'
        );
        expect(combining).toBe(precomposed);
    });
    it('distinct unicode paths do not collide', () => {
        const a = normalizeServerAddress('http://example.com/سلام');
        const b = normalizeServerAddress('http://example.com/سلا');
        const c = normalizeServerAddress('http://example.com/中文');
        expect(new Set([a, b, c]).size).toBe(3);
    });
    it('rejects encoded slash, backslash and controls in segments', () => {
        for (const bad of ['%2F', '%5C', '%00', '%1F', '%7F', '%C0%AF']) {
            expect(() =>
                normalizeServerAddress(`http://example.com/a${bad}b`)
            ).toThrow();
        }
    });
});

describe('port and scheme normalisation', () => {
    it('drops only the scheme-default port', () => {
        expect(normalizeServerAddress('http://example.com:80/')).toBe(
            'example.com'
        );
        expect(normalizeServerAddress('https://example.com:443/')).toBe(
            'example.com'
        );
    });
    it('non-default ports for the scheme stay distinct identities', () => {
        const bare = normalizeServerAddress('http://example.com/');
        const http443 = normalizeServerAddress('http://example.com:443/');
        const https80 = normalizeServerAddress('https://example.com:80/');
        const https8443 = normalizeServerAddress(
            'https://example.com:8443/'
        );
        expect(http443).toBe('example.com:443');
        expect(https80).toBe('example.com:80');
        expect(new Set([bare, http443, https80, https8443]).size).toBe(4);
    });
    it('rejects out-of-range and non-http schemes', () => {
        expect(() =>
            normalizeServerAddress('http://example.com:99999/')
        ).toThrow();
        expect(() => normalizeServerAddress('ws://example.com/')).toThrow();
    });
});

describe('recovery kit full path', () => {
    const owner = generateSigningKeyPair();
    const record = signRecord(owner.secretKey, {
        recordId: 'fav-1',
        version: 1,
        previousHash: new Uint8Array(32),
        ciphertextHash: fromHex('aa'.repeat(32)),
        tombstone: false,
    });
    const h1 = signManifest(owner.secretKey, 1, new Uint8Array(32), [record]);
    const hwm = acceptHead(owner.publicKey, null, [h1]);
    const kit = createRecoveryKit(owner.secretKey, owner.publicKey, hwm);

    it('checkpoint encrypts, decrypts and verifies', () => {
        const box = encryptCheckpoint(kit.secret, kit.checkpoint);
        const restored = decryptCheckpoint(kit.secret, box);
        expect(restored.seq).toBe(kit.checkpoint.seq);
        expect(restored.headHash).toEqual(kit.checkpoint.headHash);
        expect(restored.signingPublicKey).toEqual(owner.publicKey);
    });
    it('wrong secret and tampered box reject', () => {
        const box = encryptCheckpoint(kit.secret, kit.checkpoint);
        expect(() => decryptCheckpoint(randomBytes(16), box)).toThrow();
        const tampered = { ...box, ciphertext: Uint8Array.from(box.ciphertext) };
        tampered.ciphertext[0] ^= 1;
        expect(() => decryptCheckpoint(kit.secret, tampered)).toThrow();
    });
    it('recovery exactly at checkpoint and with later chain; older rejects', () => {
        expect(verifyRecoveryChain(kit, []).seq).toBe(1);
        const r2 = signRecord(owner.secretKey, {
            recordId: 'fav-1',
            version: 2,
            previousHash: headHash(h1),
            ciphertextHash: fromHex('bb'.repeat(32)),
            tombstone: true,
        });
        const h2 = signManifest(owner.secretKey, 2, headHash(h1), [r2]);
        expect(verifyRecoveryChain(kit, [h2]).seq).toBe(2);
        expect(() => verifyRecoveryChain(kit, [h1])).toThrow();
    });
});

describe('per-record signature acceptance', () => {
    const owner = generateSigningKeyPair();
    const attacker = generateSigningKeyPair();
    const ciphertext = new TextEncoder().encode('synthetic-ciphertext');
    const good = signRecord(owner.secretKey, {
        recordId: 'fav-1',
        version: 1,
        previousHash: new Uint8Array(32),
        ciphertextHash: hash512(ciphertext),
        tombstone: false,
    });
    const head = signManifest(owner.secretKey, 1, new Uint8Array(32), [good]);

    it('accepts fully verified records with matching ciphertext', () => {
        expect(
            acceptManifestRecords(
                owner.publicKey,
                head,
                [good],
                new Map([['fav-1', ciphertext]])
            )
        ).toEqual([good]);
    });
    it('rejects attacker-signed record even inside a valid manifest shape', () => {
        const forged = signRecord(attacker.secretKey, {
            recordId: 'fav-1',
            version: 1,
            previousHash: new Uint8Array(32),
            ciphertextHash: hash512(ciphertext),
            tombstone: false,
        });
        // Manifest commits the forged hash and is owner-signed; record
        // signature must still fail acceptance.
        const forgedHead = signManifest(
            owner.secretKey,
            1,
            new Uint8Array(32),
            [forged]
        );
        expect(() =>
            acceptManifestRecords(owner.publicKey, forgedHead, [forged])
        ).toThrow(/record signature/);
    });
    it('rejects tampered record, uncommitted record, duplicates, bad ciphertext', () => {
        const tampered = { ...good, version: 2 };
        expect(() =>
            acceptManifestRecords(owner.publicKey, head, [tampered])
        ).toThrow();
        const other = signRecord(owner.secretKey, {
            recordId: 'fav-2',
            version: 1,
            previousHash: new Uint8Array(32),
            ciphertextHash: hash512(ciphertext),
            tombstone: false,
        });
        expect(() =>
            acceptManifestRecords(owner.publicKey, head, [other])
        ).toThrow(/not committed/);
        expect(() =>
            acceptManifestRecords(owner.publicKey, head, [good, good])
        ).toThrow();
        expect(() =>
            acceptManifestRecords(
                owner.publicKey,
                head,
                [good],
                new Map([['fav-1', new Uint8Array([1, 2, 3])]])
            )
        ).toThrow(/ciphertext/);
    });
});

describe('rotation, deletion and rollback edge cases', () => {
    it('rotation rejects wrong expected old key and self-independent proof', () => {
        const owner = generateSigningKeyPair();
        const next = generateSigningKeyPair();
        const independent = generateSigningKeyPair();
        const stranger = generateSigningKeyPair();
        const rotation = createSigningRotation(
            2,
            owner.secretKey,
            owner.publicKey,
            next.publicKey,
            new Uint8Array(64),
            independent.secretKey
        );
        expect(
            verifySigningRotation(
                rotation,
                2,
                independent.publicKey,
                owner.publicKey
            )
        ).toBe(true);
        expect(
            verifySigningRotation(
                rotation,
                2,
                independent.publicKey,
                stranger.publicKey
            )
        ).toBe(false);
        expect(verifySigningRotation(rotation, 3, independent.publicKey)).toBe(
            false
        );
        const selfProof = createSigningRotation(
            2,
            owner.secretKey,
            owner.publicKey,
            next.publicKey,
            new Uint8Array(64),
            owner.secretKey
        );
        expect(verifySigningRotation(selfProof, 2, owner.publicKey)).toBe(
            false
        );
    });
    it('deletion: cancel restores, early delete and replayed actions reject', () => {
        const authority = generateSigningKeyPair();
        const lifecycle = {
            state: 'active' as const,
            authority: { publicKey: authority.publicKey, establishedAtSeq: 1 },
            quarantineStartedAt: null,
        };
        const quarantined = transitionVault(
            lifecycle,
            'quarantine',
            'vault-a',
            1000,
            signDeletionAction(
                authority.secretKey,
                'quarantine',
                'vault-a',
                1000
            )
        );
        expect(() =>
            transitionVault(
                quarantined,
                'quarantine',
                'vault-a',
                2000,
                signDeletionAction(
                    authority.secretKey,
                    'quarantine',
                    'vault-a',
                    2000
                )
            )
        ).toThrow();
        const cancelled = transitionVault(
            quarantined,
            'cancel',
            'vault-a',
            3000,
            signDeletionAction(authority.secretKey, 'cancel', 'vault-a', 3000)
        );
        expect(cancelled.state).toBe('active');
        const at = 1000 + QUARANTINE_MS - 1;
        expect(() =>
            transitionVault(
                quarantined,
                'delete',
                'vault-a',
                at,
                signDeletionAction(authority.secretKey, 'delete', 'vault-a', at)
            )
        ).toThrow();
        // Signature for another vault must not authorise this vault.
        expect(() =>
            transitionVault(
                lifecycle,
                'quarantine',
                'vault-a',
                1000,
                signDeletionAction(
                    authority.secretKey,
                    'quarantine',
                    'vault-b',
                    1000
                )
            )
        ).toThrow(/authority/);
    });
});
