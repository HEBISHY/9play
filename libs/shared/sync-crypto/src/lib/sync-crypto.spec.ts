import {
    acceptHead,
    anchorInputBytes,
    assertPasswordNotSeverelyWeak,
    createRecoveryKit,
    createSigningRotation,
    deriveKey,
    generateSigningKeyPair,
    headHash,
    normalizeServerAddress,
    openRecord,
    openSealed,
    parseEndpointAnchor,
    pickPersonalSyncPayload,
    QUARANTINE_MS,
    rotateActivityKey,
    seal,
    sealRecord,
    applyVaultTransition,
    createAnchorInput,
    createVaultLifecycle,
    signVaultTransition,
    signManifest,
    signRecord,
    toHex,
    verifyCheckpoint,
    verifyRecord,
    verifyRecoveryChain,
    verifyReencryption,
    verifySigningRotation,
    wrapKey,
    unwrapKey,
    fromHex,
    randomBytes,
} from '../index';

describe('normalisation v1', () => {
    const cases: Array<[string, string]> = [
        ['http://example.com/', 'example.com'],
        ['https://example.com:443', 'example.com'],
        ['HTTP://EXAMPLE.COM/', 'example.com'],
        ['http://example.com:80/', 'example.com'],
        ['https://example.com:80/', 'example.com:80'],
        ['http://example.com:443/', 'example.com:443'],
        ['http://example.com:8080/', 'example.com:8080'],
        ['http://www.example.com/', 'www.example.com'],
        ['http://example.com./', 'example.com'],
        ['http://example.com/panel/', 'example.com/panel'],
        ['http://example.com/Panel', 'example.com/Panel'],
        ['http://example.com//panel//api/', 'example.com/panel/api'],
        ['http://example.com/api', 'example.com/api'],
        ['http://example.com/a/../panel', 'example.com/panel'],
        ['http://example.com/./panel', 'example.com/panel'],
        ['http://example.com/%70anel', 'example.com/panel'],
        ['http://example.com/get.php?username=u&password=p', 'example.com'],
        [
            'http://example.com/panel/player_api.php?username=u&password=p',
            'example.com/panel',
        ],
        ['http://example.com/panel_api.php', 'example.com'],
        ['http://192.168.1.10:8080/', '192.168.1.10:8080'],
        ['http://[2001:db8::1]:8080/', '[2001:db8::1]:8080'],
        ['  http://example.com/  ', 'example.com'],
    ];
    it.each(cases)('%s -> %s', (input, expected) => {
        expect(normalizeServerAddress(input)).toBe(expected);
    });
    const rejected = [
        'example.com',
        'ftp://example.com/',
        'http://user:pass@example.com/',
        'http://example.com/?x=1',
        'http://example.com/#frag',
        'http://exa mple.com/',
        'http://010.0.0.1/',
        'http://2130706433/',
        'http://[fe80::1%25eth0]/',
        '',
        'http://example.com/%zz',
    ];
    it.each(rejected)('rejects %s', (input) => {
        expect(() => normalizeServerAddress(input)).toThrow();
    });
    it('parses endpoint anchors and rejects duplicates', () => {
        expect(
            parseEndpointAnchor(
                'http://example.com:8080/get.php?username=u%20x&password=p+q'
            )
        ).toEqual({
            normalizedServer: 'example.com:8080',
            username: 'u x',
            password: 'p q',
            usernameBytes: new TextEncoder().encode('u x'),
            passwordBytes: new TextEncoder().encode('p q'),
        });
        expect(() =>
            parseEndpointAnchor(
                'http://example.com/get.php?username=a&username=b&password=p'
            )
        ).toThrow();
    });
    it('anchor bytes are unambiguous and weak passwords rejected locally', () => {
        const a = anchorInputBytes(
            createAnchorInput('example.com', 'ab', 'cdefgh')
        );
        const b = anchorInputBytes(
            createAnchorInput('example.com', 'a', 'bcdefgh')
        );
        expect(toHex(a)).not.toBe(toHex(b));
        for (const weak of ['1234', '123456', 'aaaaaa', 'password1', '1990']) {
            expect(() => assertPasswordNotSeverelyWeak(weak)).toThrow();
        }
    });
});

describe('primitives', () => {
    it('AEAD round-trips and rejects tampering/AAD mismatch', () => {
        const key = randomBytes(32);
        const box = seal(
            key,
            new TextEncoder().encode('synthetic'),
            new Uint8Array([1])
        );
        expect(
            new TextDecoder().decode(openSealed(key, box, new Uint8Array([1])))
        ).toBe('synthetic');
        expect(() => openSealed(key, box, new Uint8Array([2]))).toThrow();
        const tampered = {
            ...box,
            ciphertext: Uint8Array.from(box.ciphertext),
        };
        tampered.ciphertext[0] ^= 1;
        expect(() => openSealed(key, tampered, new Uint8Array([1]))).toThrow();
    });
    it('HKDF domains and key wrap are separated', () => {
        const ikm = randomBytes(32);
        expect(toHex(deriveKey(ikm, '9play-sync/v1/vault-id'))).not.toBe(
            toHex(deriveKey(ikm, '9play-sync/v1/vmk-wrap'))
        );
        const wrapping = randomBytes(32);
        const key = randomBytes(32);
        const box = wrapKey(wrapping, key, new Uint8Array([7]));
        expect(toHex(unwrapKey(wrapping, box, new Uint8Array([7])))).toBe(
            toHex(key)
        );
        expect(() => unwrapKey(wrapping, box, new Uint8Array([8]))).toThrow();
    });
    it('layer allowlist keeps PIN/TMDB local', () => {
        expect(
            pickPersonalSyncPayload({
                favorites: [1],
                kidsPin: '0000',
                tmdbApiKey: 'x',
                kids: true,
            })
        ).toEqual({ favorites: [1], kids: true });
    });
});

describe('signed activity, HWM, recovery, rotation, deletion', () => {
    const owner = generateSigningKeyPair();
    const record = (version: number, prev: Uint8Array, tombstone = false) =>
        signRecord(owner.secretKey, {
            recordId: 'fav-1',
            version,
            previousHash: prev,
            ciphertextHash: fromHex('aa'.repeat(32)),
            tombstone,
        });
    it('detects rollback and fork, accepts connected chain', () => {
        const r1 = record(1, new Uint8Array(32));
        expect(verifyRecord(owner.publicKey, r1)).toBe(true);
        const h1 = signManifest(owner.secretKey, 1, new Uint8Array(32), [r1]);
        const hwm = acceptHead(owner.publicKey, null, [h1]);
        const r2 = record(2, headHash(h1), true);
        const h2 = signManifest(owner.secretKey, 2, headHash(h1), [r2]);
        expect(acceptHead(owner.publicKey, hwm, [h2]).seq).toBe(2);
        expect(() => acceptHead(owner.publicKey, hwm, [h1])).toThrow(
            /rollback/
        );
        const fork = signManifest(owner.secretKey, 2, new Uint8Array(32), [r2]);
        expect(() => acceptHead(owner.publicKey, hwm, [fork])).toThrow(/fork/);
    });
    it('recovery kit verifies checkpoint chain and rejects older heads', () => {
        const h1 = signManifest(owner.secretKey, 1, new Uint8Array(32), [
            record(1, new Uint8Array(32)),
        ]);
        const hwm = acceptHead(owner.publicKey, null, [h1]);
        const independent = generateSigningKeyPair();
        const deletion = createVaultLifecycle(
            'vault-a',
            generateSigningKeyPair().publicKey
        );
        const kit = createRecoveryKit(owner.secretKey, owner.publicKey, hwm, {
            vaultId: 'vault-a',
            signingEpoch: 1,
            independentPublicKey: independent.publicKey,
            deletionHighWaterMark: {
                vaultId: 'vault-a',
                stateSeq: deletion.stateSeq,
                stateHash: deletion.stateHash,
            },
        });
        expect(kit.secret).toHaveLength(16);
        expect(verifyCheckpoint(kit.checkpoint)).toBe(true);
        const h2 = signManifest(owner.secretKey, 2, headHash(h1), [
            record(2, headHash(h1)),
        ]);
        expect(verifyRecoveryChain(kit, [h2]).seq).toBe(2);
        expect(() => verifyRecoveryChain(kit, [h1])).toThrow();
    });
    it('signing rotation needs independent proof; AK rotation keeps old readable', () => {
        const next = generateSigningKeyPair();
        const independent = generateSigningKeyPair();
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
            verifySigningRotation(rotation, 2, owner.publicKey, owner.publicKey)
        ).toBe(false);
        let ring = { currentEpoch: 1, keys: new Map([[1, randomBytes(32)]]) };
        const sealedOld = sealRecord(
            ring,
            new TextEncoder().encode('old'),
            new Uint8Array()
        );
        ring = rotateActivityKey(ring, randomBytes(32));
        const plain = openRecord(
            ring,
            sealedOld.epoch,
            sealedOld.box,
            new Uint8Array()
        );
        expect(new TextDecoder().decode(plain)).toBe('old');
        expect(verifyReencryption([plain], [plain])).toBe(true);
    });
    it('second holder without authority cannot quarantine', () => {
        const authority = generateSigningKeyPair();
        const stranger = generateSigningKeyPair();
        const lifecycle = createVaultLifecycle('vault-a', authority.publicKey);
        const forged = signVaultTransition(
            stranger.secretKey,
            lifecycle,
            'quarantine'
        );
        expect(() => applyVaultTransition(lifecycle, forged)).toThrow(
            /does not extend/
        );
        const quarantined = applyVaultTransition(
            lifecycle,
            signVaultTransition(authority.secretKey, lifecycle, 'quarantine')
        );
        expect(quarantined.state).toBe('quarantined');
        expect(QUARANTINE_MS).toBe(30 * 24 * 60 * 60 * 1000);
    });
});
