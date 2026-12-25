import {
    acceptEncryptedRecoveryCheckpoint,
    acceptHead,
    anchorInputBytes,
    applyVaultTransition,
    assessServerTime,
    assertPasswordNotSeverelyWeak,
    createAnchorInput,
    createRecoveryKit,
    createSigningRotation,
    createVaultLifecycle,
    decryptCheckpoint,
    encryptCheckpoint,
    fromHex,
    generateSigningKeyPair,
    headHash,
    parseEndpointAnchor,
    QUARANTINE_MS,
    serverAcceptanceReceiptBytes,
    signCheckpoint,
    signManifest,
    signMessage,
    signRecord,
    signVaultTransition,
    toHex,
    vaultDeletionHighWaterMark,
    vaultTransitionHash,
    verifySigningRotation,
    verifyVaultDeletionChain,
    type ServerAcceptanceReceipt,
    type SignedVaultTransition,
    type VaultDeletionHighWaterMark,
    type VaultLifecycleState,
    type VaultStateCasStore,
} from '../index';

const trustedAssessment = {
    status: 'trusted' as const,
    reason: 'test',
    wallDeltaMs: 0,
};

function receiptFor(
    serverSecretKey: Uint8Array,
    state: VaultLifecycleState,
    acceptedAtMs: number
): ServerAcceptanceReceipt {
    if (!state.quarantineTransitionHash) throw new Error('not quarantined');
    const unsigned = {
        vaultId: state.vaultId,
        transitionHash: state.quarantineTransitionHash,
        stateSeq: state.stateSeq,
        stateHash: state.stateHash,
        acceptedAtMs,
    };
    return {
        ...unsigned,
        signature: signMessage(
            serverSecretKey,
            serverAcceptanceReceiptBytes(unsigned)
        ),
    };
}

describe('blocking fix: exact credential whitespace (option A)', () => {
    it('keeps leading/trailing spaces in username and password identity', () => {
        const exact = createAnchorInput(
            'example.com',
            ' synthetic-user ',
            ' synthetic-password-42 '
        );
        const trimmed = createAnchorInput(
            'example.com',
            'synthetic-user',
            'synthetic-password-42'
        );
        expect(exact.usernameBytes).toEqual(
            new TextEncoder().encode(' synthetic-user ')
        );
        expect(exact.passwordBytes).toEqual(
            new TextEncoder().encode(' synthetic-password-42 ')
        );
        expect(toHex(anchorInputBytes(exact))).not.toBe(
            toHex(anchorInputBytes(trimmed))
        );
        const parsed = parseEndpointAnchor(
            'http://example.com/get.php?username=%20synthetic-user%20&password=%20synthetic-password-42%20'
        );
        expect(parsed.username).toBe(' synthetic-user ');
        expect(parsed.password).toBe(' synthetic-password-42 ');
        expect(toHex(anchorInputBytes(parsed))).toBe(
            toHex(anchorInputBytes(exact))
        );
    });

    it('rejects blank credentials and weak core surrounded by spaces', () => {
        expect(() =>
            createAnchorInput('example.com', '   ', 'synthetic-password-42')
        ).toThrow();
        expect(() =>
            createAnchorInput('example.com', 'synthetic-user', '   ')
        ).toThrow();
        expect(() => assertPasswordNotSeverelyWeak(' 1234 ')).toThrow();
        expect(() =>
            anchorInputBytes(
                createAnchorInput('example.com', 'synthetic-user', ' 1234 ')
            )
        ).toThrow(/weak/);
    });
});

describe('blocking fix: deletion state machine, receipt, CAS and time', () => {
    const authority = generateSigningKeyPair();
    const server = generateSigningKeyPair();
    const founding = createVaultLifecycle('vault-a', authority.publicKey);
    const quarantine = signVaultTransition(
        authority.secretKey,
        founding,
        'quarantine'
    );
    const quarantined = applyVaultTransition(founding, quarantine);
    const acceptedAt = 1_700_000_000_000;
    const receipt = receiptFor(server.secretKey, quarantined, acceptedAt);

    it('replay after cancel cannot revive the old quarantine', () => {
        const cancelled = applyVaultTransition(
            quarantined,
            signVaultTransition(authority.secretKey, quarantined, 'cancel')
        );
        expect(() => applyVaultTransition(cancelled, quarantine)).toThrow();
        const deleteFromCancelled = signVaultTransition(
            authority.secretKey,
            cancelled,
            'delete'
        );
        expect(() =>
            applyVaultTransition(cancelled, deleteFromCancelled, {
                quarantineReceipt: receipt,
                serverReceiptPublicKey: server.publicKey,
                trustedNowMs: acceptedAt + QUARANTINE_MS,
                timeAssessment: trustedAssessment,
            })
        ).toThrow();
    });

    it('final deletion starts at server acceptance, not client-chosen time', () => {
        const deletion = signVaultTransition(
            authority.secretKey,
            quarantined,
            'delete'
        );
        const options = {
            quarantineReceipt: receipt,
            serverReceiptPublicKey: server.publicKey,
            timeAssessment: trustedAssessment,
        };
        expect(() =>
            applyVaultTransition(quarantined, deletion, {
                ...options,
                trustedNowMs: acceptedAt + QUARANTINE_MS - 1,
            })
        ).toThrow(/trusted quarantine receipt/);
        expect(
            applyVaultTransition(quarantined, deletion, {
                ...options,
                trustedNowMs: acceptedAt + QUARANTINE_MS,
            }).state
        ).toBe('deleted');
        expect(() =>
            applyVaultTransition(quarantined, deletion, {
                ...options,
                trustedNowMs: acceptedAt + QUARANTINE_MS,
                timeAssessment: {
                    status: 'suspect',
                    reason: 'future jump',
                    wallDeltaMs: QUARANTINE_MS,
                },
            })
        ).toThrow(/trusted quarantine receipt/);
        const tampered = {
            ...receipt,
            acceptedAtMs: acceptedAt - QUARANTINE_MS,
        };
        expect(() =>
            applyVaultTransition(quarantined, deletion, {
                ...options,
                quarantineReceipt: tampered,
                trustedNowMs: acceptedAt,
            })
        ).toThrow(/trusted quarantine receipt/);
    });

    it('chain verification rejects rollback/fork against trusted HWM', () => {
        const cancelled = applyVaultTransition(
            quarantined,
            signVaultTransition(authority.secretKey, quarantined, 'cancel')
        );
        const hwm = vaultDeletionHighWaterMark(cancelled);
        expect(
            verifyVaultDeletionChain(
                founding,
                [
                    quarantine,
                    signVaultTransition(
                        authority.secretKey,
                        quarantined,
                        'cancel'
                    ),
                ],
                hwm
            ).stateSeq
        ).toBe(2);
        expect(() =>
            verifyVaultDeletionChain(founding, [quarantine], hwm)
        ).toThrow(/rollback or fork/);
        expect(() =>
            verifyVaultDeletionChain(
                { ...founding, stateHash: new Uint8Array(64) },
                [quarantine]
            )
        ).toThrow(/invalid founding/);
    });

    it('local CAS contract admits one competing transition only', async () => {
        let current = quarantined;
        const applied = new Set<string>();
        const store: VaultStateCasStore = {
            async compareAndSwapVaultState(
                expected: VaultDeletionHighWaterMark,
                next: VaultLifecycleState,
                transition: SignedVaultTransition
            ) {
                const hash = toHex(vaultTransitionHash(transition));
                if (applied.has(hash)) return 'already-applied';
                if (
                    expected.vaultId !== current.vaultId ||
                    expected.stateSeq !== current.stateSeq ||
                    toHex(expected.stateHash) !== toHex(current.stateHash)
                ) {
                    return 'conflict';
                }
                current = next;
                applied.add(hash);
                return 'applied';
            },
        };
        const cancel = signVaultTransition(
            authority.secretKey,
            quarantined,
            'cancel'
        );
        const deletion = signVaultTransition(
            authority.secretKey,
            quarantined,
            'delete'
        );
        const cancelled = applyVaultTransition(quarantined, cancel);
        const deleted = applyVaultTransition(quarantined, deletion, {
            quarantineReceipt: receipt,
            serverReceiptPublicKey: server.publicKey,
            trustedNowMs: acceptedAt + QUARANTINE_MS,
            timeAssessment: trustedAssessment,
        });
        const expected = vaultDeletionHighWaterMark(quarantined);
        const results = await Promise.all([
            store.compareAndSwapVaultState(expected, cancelled, cancel),
            store.compareAndSwapVaultState(expected, deleted, deletion),
        ]);
        expect(results.sort()).toEqual(['applied', 'conflict']);
        const winner = results[0] === 'applied' ? cancel : deletion;
        const winnerState = winner === cancel ? cancelled : deleted;
        await expect(
            store.compareAndSwapVaultState(expected, winnerState, winner)
        ).resolves.toBe('already-applied');
    });

    it('server time assessment fails closed on future/backward/NTP/restart jumps', () => {
        const policy = {
            maxFutureJumpMs: 5_000,
            maxBackwardJumpMs: 5_000,
            maxNtpOffsetMs: 1_000,
            maxUnaccountedRestartMs: 60_000,
        };
        const previous = {
            wallClockMs: acceptedAt,
            monotonicMs: 100_000,
            bootId: 'boot-a',
            ntpSynchronized: true,
            ntpOffsetMs: 10,
        };
        expect(
            assessServerTime(
                previous,
                {
                    ...previous,
                    wallClockMs: acceptedAt + 10_000,
                    monotonicMs: 110_000,
                },
                policy
            ).status
        ).toBe('trusted');
        expect(
            assessServerTime(
                previous,
                {
                    ...previous,
                    wallClockMs: acceptedAt + QUARANTINE_MS,
                    monotonicMs: 110_000,
                },
                policy
            ).status
        ).toBe('suspect');
        expect(
            assessServerTime(
                previous,
                {
                    ...previous,
                    wallClockMs: acceptedAt - 60_000,
                    monotonicMs: 110_000,
                },
                policy
            ).status
        ).toBe('suspect');
        expect(
            assessServerTime(
                previous,
                { ...previous, ntpSynchronized: false },
                policy
            ).status
        ).toBe('suspect');
        expect(
            assessServerTime(
                previous,
                {
                    ...previous,
                    bootId: 'boot-b',
                    monotonicMs: 0,
                    wallClockMs: acceptedAt + QUARANTINE_MS,
                },
                policy
            ).status
        ).toBe('suspect');
    });
});

describe('blocking fix: mandatory rotation pin and recovery trust anchor', () => {
    const owner = generateSigningKeyPair();
    const independent = generateSigningKeyPair();
    const deletionAuthority = generateSigningKeyPair();
    const foundingDeletion = createVaultLifecycle(
        'vault-a',
        deletionAuthority.publicKey
    );
    const record = (version: number, prev: Uint8Array) =>
        signRecord(owner.secretKey, {
            recordId: 'fav-1',
            version,
            previousHash: prev,
            ciphertextHash: fromHex('aa'.repeat(32)),
            tombstone: false,
        });
    const h1 = signManifest(owner.secretKey, 1, new Uint8Array(32), [
        record(1, new Uint8Array(32)),
    ]);
    const hwm1 = acceptHead(owner.publicKey, null, [h1]);
    const kit = createRecoveryKit(owner.secretKey, owner.publicKey, hwm1, {
        vaultId: 'vault-a',
        signingEpoch: 1,
        independentPublicKey: independent.publicKey,
        deletionHighWaterMark: vaultDeletionHighWaterMark(foundingDeletion),
    });
    const h2 = signManifest(owner.secretKey, 2, headHash(h1), [
        record(2, headHash(h1)),
    ]);
    const hwm2 = acceptHead(owner.publicKey, hwm1, [h2]);
    const latest = signCheckpoint(owner.secretKey, {
        ...kit.checkpoint,
        seq: hwm2.seq,
        headHash: hwm2.headHash,
        merkleRoot: hwm2.merkleRoot,
    });

    it('rotation without expected old key rejects at runtime', () => {
        const next = generateSigningKeyPair();
        const rotation = createSigningRotation(
            2,
            owner.secretKey,
            owner.publicKey,
            next.publicKey,
            headHash(h1),
            independent.secretKey
        );
        expect(
            verifySigningRotation(
                rotation,
                2,
                independent.publicKey,
                undefined as unknown as Uint8Array
            )
        ).toBe(false);
    });

    it('accepts encrypted checkpoint only through connected chain to it', () => {
        const accepted = acceptEncryptedRecoveryCheckpoint(
            kit,
            encryptCheckpoint(kit.secret, latest),
            [h2]
        );
        expect(accepted.highWaterMark.seq).toBe(2);
        expect(() =>
            acceptEncryptedRecoveryCheckpoint(
                kit,
                encryptCheckpoint(kit.secret, latest),
                []
            )
        ).toThrow(/does not end/);
    });

    it('rejects forged-key, older, equal-seq fork and gapped checkpoints', () => {
        const attacker = generateSigningKeyPair();
        const forged = signCheckpoint(attacker.secretKey, {
            ...latest,
            signingPublicKey: attacker.publicKey,
        });
        expect(() =>
            decryptCheckpoint(
                kit.secret,
                encryptCheckpoint(kit.secret, forged),
                kit.checkpoint
            )
        ).toThrow(/not pinned/);

        const kitAt2 = {
            secret: kit.secret,
            checkpoint: latest,
        };
        expect(() =>
            decryptCheckpoint(
                kit.secret,
                encryptCheckpoint(kit.secret, kit.checkpoint),
                kitAt2.checkpoint
            )
        ).toThrow(/does not extend/);

        const fork = signCheckpoint(owner.secretKey, {
            ...kit.checkpoint,
            headHash: fromHex('bb'.repeat(64)),
        });
        expect(() =>
            decryptCheckpoint(
                kit.secret,
                encryptCheckpoint(kit.secret, fork),
                kit.checkpoint
            )
        ).toThrow(/fork/);

        const h3 = signManifest(owner.secretKey, 3, headHash(h2), [
            record(3, headHash(h2)),
        ]);
        const hwm3 = acceptHead(owner.publicKey, hwm2, [h3]);
        const latest3 = signCheckpoint(owner.secretKey, {
            ...latest,
            seq: hwm3.seq,
            headHash: hwm3.headHash,
            merkleRoot: hwm3.merkleRoot,
        });
        expect(() =>
            acceptEncryptedRecoveryCheckpoint(
                kit,
                encryptCheckpoint(kit.secret, latest3),
                [h3]
            )
        ).toThrow(/gap|fork/);
    });

    it('accepts verified signing rotation in recovery chain, rejects unpinned', () => {
        const next = generateSigningKeyPair();
        const rotation = createSigningRotation(
            2,
            owner.secretKey,
            owner.publicKey,
            next.publicKey,
            headHash(h1),
            independent.secretKey
        );
        const rotatedRecord = signRecord(next.secretKey, {
            recordId: 'fav-1',
            version: 2,
            previousHash: headHash(h1),
            ciphertextHash: fromHex('cc'.repeat(32)),
            tombstone: false,
        });
        const rotatedHead = signManifest(next.secretKey, 2, headHash(h1), [
            rotatedRecord,
        ]);
        const rotatedHwm = {
            seq: 2,
            headHash: headHash(rotatedHead),
            merkleRoot: rotatedHead.merkleRoot,
        };
        const rotatedCheckpoint = signCheckpoint(next.secretKey, {
            ...kit.checkpoint,
            seq: rotatedHwm.seq,
            headHash: rotatedHwm.headHash,
            merkleRoot: rotatedHwm.merkleRoot,
            signingEpoch: 2,
            signingPublicKey: next.publicKey,
        });
        expect(
            acceptEncryptedRecoveryCheckpoint(
                kit,
                encryptCheckpoint(kit.secret, rotatedCheckpoint),
                [rotatedHead],
                { rotations: [rotation] }
            ).highWaterMark.seq
        ).toBe(2);
        expect(() =>
            acceptEncryptedRecoveryCheckpoint(
                kit,
                encryptCheckpoint(kit.secret, rotatedCheckpoint),
                [rotatedHead]
            )
        ).toThrow(/not pinned/);
    });

    it('changed deletion state in checkpoint requires exact verified HWM', () => {
        const quarantined = applyVaultTransition(
            foundingDeletion,
            signVaultTransition(
                deletionAuthority.secretKey,
                foundingDeletion,
                'quarantine'
            )
        );
        const changed = signCheckpoint(owner.secretKey, {
            ...latest,
            deletionStateSeq: quarantined.stateSeq,
            deletionStateHash: quarantined.stateHash,
        });
        const box = encryptCheckpoint(kit.secret, changed);
        expect(() => acceptEncryptedRecoveryCheckpoint(kit, box, [h2])).toThrow(
            /deletion state not verified/
        );
        expect(
            acceptEncryptedRecoveryCheckpoint(kit, box, [h2], {
                verifiedDeletionHighWaterMark:
                    vaultDeletionHighWaterMark(quarantined),
            }).highWaterMark.seq
        ).toBe(2);
    });
});
