import {
    acceptEncryptedRecoveryCheckpoint,
    acceptHead,
    anchorInputBytes,
    applyVaultTransition,
    assessQuarantineElapsed,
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
    restartDowntimeEvidenceBytes,
    serverAcceptanceReceiptBytes,
    signCheckpoint,
    signManifest,
    signMessage,
    signRecord,
    signVaultTransition,
    toHex,
    trustedTimeSampleHash,
    vaultDeletionHighWaterMark,
    vaultTransitionHash,
    verifySigningRotation,
    verifyVaultDeletionChain,
    type QuarantineTimeSegment,
    type RestartDowntimeEvidence,
    type ServerAcceptanceReceipt,
    type ServerTimePolicy,
    type SignedVaultTransition,
    type TrustedTimeSample,
    type VaultDeletionHighWaterMark,
    type VaultLifecycleState,
    type VaultStateCasStore,
} from '../index';

const timePolicy: ServerTimePolicy = {
    maxFutureJumpMs: 5_000,
    maxBackwardJumpMs: 5_000,
    maxNtpOffsetMs: 1_000,
    maxRestartEvidenceToleranceMs: 60_000,
};

function timeSample(
    wallClockMs: number,
    monotonicMs: number,
    bootId = 'boot-a',
    overrides: Partial<TrustedTimeSample> = {}
): TrustedTimeSample {
    return {
        wallClockMs,
        monotonicMs,
        bootId,
        ntpSynchronized: true,
        ntpOffsetMs: 10,
        ...overrides,
    };
}

function timeSegment(
    fromMs: number,
    durationMs: number,
    bootId = 'boot-a',
    monotonicStartMs = 0
): QuarantineTimeSegment {
    return {
        previous: timeSample(fromMs, monotonicStartMs, bootId),
        current: timeSample(
            fromMs + durationMs,
            monotonicStartMs + durationMs,
            bootId
        ),
    };
}

function deleteOptions(
    serverPublicKey: Uint8Array,
    receipt: ServerAcceptanceReceipt,
    trustedNowMs: number,
    chain: readonly QuarantineTimeSegment[] = [
        timeSegment(receipt.acceptedAtMs, trustedNowMs - receipt.acceptedAtMs),
    ],
    downtimeAttestationPublicKey?: Uint8Array
) {
    return {
        quarantineReceipt: receipt,
        serverReceiptPublicKey: serverPublicKey,
        trustedNowMs,
        quarantineTimeChain: chain,
        serverTimePolicy: timePolicy,
        downtimeAttestationPublicKey,
    };
}

function downtimeEvidence(
    attestationSecretKey: Uint8Array,
    previous: TrustedTimeSample,
    currentBootId: string,
    downtimeStartedAtMs: number,
    downtimeEndedAtMs: number,
    evidenceId = 'evidence-1'
): RestartDowntimeEvidence {
    const unsigned = {
        evidenceId,
        previousBootId: previous.bootId,
        currentBootId,
        previousSampleHash: trustedTimeSampleHash(previous),
        downtimeStartedAtMs,
        downtimeEndedAtMs,
    };
    return {
        ...unsigned,
        signature: signMessage(
            attestationSecretKey,
            restartDowntimeEvidenceBytes(unsigned)
        ),
    };
}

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
            applyVaultTransition(
                cancelled,
                deleteFromCancelled,
                deleteOptions(
                    server.publicKey,
                    receipt,
                    acceptedAt + QUARANTINE_MS
                )
            )
        ).toThrow();
    });

    it('final deletion starts at server acceptance, not client-chosen time', () => {
        const deletion = signVaultTransition(
            authority.secretKey,
            quarantined,
            'delete'
        );
        expect(() =>
            applyVaultTransition(
                quarantined,
                deletion,
                deleteOptions(
                    server.publicKey,
                    receipt,
                    acceptedAt + QUARANTINE_MS - 1
                )
            )
        ).toThrow(/trusted quarantine receipt/);
        expect(
            applyVaultTransition(
                quarantined,
                deletion,
                deleteOptions(
                    server.publicKey,
                    receipt,
                    acceptedAt + QUARANTINE_MS
                )
            ).state
        ).toBe('deleted');
        const suspectSegment: QuarantineTimeSegment = {
            previous: timeSample(acceptedAt, 0),
            current: timeSample(
                acceptedAt + QUARANTINE_MS,
                QUARANTINE_MS,
                'boot-a',
                {
                    ntpSynchronized: false,
                }
            ),
        };
        expect(() =>
            applyVaultTransition(
                quarantined,
                deletion,
                deleteOptions(
                    server.publicKey,
                    receipt,
                    acceptedAt + QUARANTINE_MS,
                    [suspectSegment]
                )
            )
        ).toThrow(/trusted quarantine receipt/);
        const tampered = {
            ...receipt,
            acceptedAtMs: acceptedAt - QUARANTINE_MS,
        };
        expect(() =>
            applyVaultTransition(
                quarantined,
                deletion,
                deleteOptions(server.publicKey, tampered, acceptedAt)
            )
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
        const deleted = applyVaultTransition(
            quarantined,
            deletion,
            deleteOptions(server.publicKey, receipt, acceptedAt + QUARANTINE_MS)
        );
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
        const previous = timeSample(acceptedAt, 100_000);
        const trusted = assessServerTime(
            previous,
            timeSample(acceptedAt + 10_000, 110_000),
            timePolicy
        );
        expect(trusted.status).toBe('trusted');
        expect(trusted.creditedElapsedMs).toBe(10_000);
        expect(
            assessServerTime(
                previous,
                timeSample(acceptedAt + QUARANTINE_MS, 110_000),
                timePolicy
            ).status
        ).toBe('suspect');
        expect(
            assessServerTime(
                previous,
                timeSample(acceptedAt - 60_000, 110_000),
                timePolicy
            ).status
        ).toBe('suspect');
        expect(
            assessServerTime(
                previous,
                { ...previous, ntpSynchronized: false },
                timePolicy
            ).status
        ).toBe('suspect');
        const restart = assessServerTime(
            previous,
            timeSample(acceptedAt + QUARANTINE_MS, 0, 'boot-b'),
            timePolicy
        );
        expect(restart.status).toBe('suspect');
        expect(restart.creditedElapsedMs).toBe(0);
        // A small restart increase that the old unaccounted-restart
        // allowance accepted is now suspect and credits nothing.
        const smallRestart = assessServerTime(
            previous,
            timeSample(acceptedAt + 5 * 60_000, 0, 'boot-b'),
            timePolicy
        );
        expect(smallRestart.status).toBe('suspect');
        expect(smallRestart.creditedElapsedMs).toBe(0);
    });

    it('unproven restart time cannot satisfy the 30-day quarantine', () => {
        const deletion = signVaultTransition(
            authority.secretKey,
            quarantined,
            'delete'
        );
        const restartSegment: QuarantineTimeSegment = {
            previous: timeSample(acceptedAt, 100_000, 'boot-a'),
            current: timeSample(acceptedAt + QUARANTINE_MS, 0, 'boot-b'),
        };
        expect(() =>
            applyVaultTransition(
                quarantined,
                deletion,
                deleteOptions(
                    server.publicKey,
                    receipt,
                    acceptedAt + QUARANTINE_MS,
                    [restartSegment]
                )
            )
        ).toThrow(/trusted quarantine receipt/);

        const dayMs = 24 * 60 * 60 * 1000;
        const repeatedRestarts: QuarantineTimeSegment[] = [];
        for (let day = 0; day < 30; day++) {
            repeatedRestarts.push({
                previous: timeSample(
                    acceptedAt + day * dayMs,
                    0,
                    `boot-${day}`
                ),
                current: timeSample(
                    acceptedAt + (day + 1) * dayMs,
                    0,
                    `boot-${day + 1}`
                ),
            });
        }
        const elapsed = assessQuarantineElapsed(
            receipt,
            repeatedRestarts,
            timePolicy,
            acceptedAt + QUARANTINE_MS
        );
        expect(elapsed.status).toBe('suspect');
        expect(elapsed.creditedElapsedMs).toBe(0);
    });

    it('evidenced downtime credits only the proved duration', () => {
        const attestation = generateSigningKeyPair();
        const deletion = signVaultTransition(
            authority.secretKey,
            quarantined,
            'delete'
        );
        const previous = timeSample(acceptedAt, 100_000, 'boot-a');
        const current = timeSample(acceptedAt + QUARANTINE_MS, 0, 'boot-b');
        const evidence = downtimeEvidence(
            attestation.secretKey,
            previous,
            'boot-b',
            acceptedAt,
            acceptedAt + QUARANTINE_MS
        );
        const assessment = assessServerTime(previous, current, timePolicy, {
            restartEvidence: evidence,
            downtimeAttestationPublicKey: attestation.publicKey,
        });
        expect(assessment.status).toBe('trusted');
        expect(assessment.creditedElapsedMs).toBe(QUARANTINE_MS);
        expect(
            applyVaultTransition(
                quarantined,
                deletion,
                deleteOptions(
                    server.publicKey,
                    receipt,
                    acceptedAt + QUARANTINE_MS,
                    [{ previous, current, restartEvidence: evidence }],
                    attestation.publicKey
                )
            ).state
        ).toBe('deleted');

        const dayMs = 24 * 60 * 60 * 1000;
        const shortEvidence = downtimeEvidence(
            attestation.secretKey,
            previous,
            'boot-b',
            acceptedAt,
            acceptedAt + 29 * dayMs,
            'evidence-short'
        );
        const shortAssessment = assessServerTime(
            previous,
            current,
            timePolicy,
            {
                restartEvidence: shortEvidence,
                downtimeAttestationPublicKey: attestation.publicKey,
            }
        );
        expect(shortAssessment.status).toBe('trusted');
        expect(shortAssessment.creditedElapsedMs).toBe(29 * dayMs);
        expect(() =>
            applyVaultTransition(
                quarantined,
                deletion,
                deleteOptions(
                    server.publicKey,
                    receipt,
                    acceptedAt + QUARANTINE_MS,
                    [
                        {
                            previous,
                            current,
                            restartEvidence: shortEvidence,
                        },
                    ],
                    attestation.publicKey
                )
            )
        ).toThrow(/trusted quarantine receipt/);
    });

    it('invalid downtime evidence is suspect in every variant', () => {
        const attestation = generateSigningKeyPair();
        const attacker = generateSigningKeyPair();
        const previous = timeSample(acceptedAt, 100_000, 'boot-a');
        const current = timeSample(acceptedAt + QUARANTINE_MS, 0, 'boot-b');
        const valid = downtimeEvidence(
            attestation.secretKey,
            previous,
            'boot-b',
            acceptedAt,
            acceptedAt + QUARANTINE_MS
        );
        const variants: Array<{
            evidence: RestartDowntimeEvidence;
            key: Uint8Array;
            sample?: TrustedTimeSample;
        }> = [
            {
                evidence: downtimeEvidence(
                    attacker.secretKey,
                    previous,
                    'boot-b',
                    acceptedAt,
                    acceptedAt + QUARANTINE_MS,
                    'evidence-wrong-key'
                ),
                key: attestation.publicKey,
            },
            {
                evidence: { ...valid, currentBootId: 'boot-c' },
                key: attestation.publicKey,
            },
            {
                evidence: {
                    ...valid,
                    previousSampleHash: new Uint8Array(64),
                },
                key: attestation.publicKey,
            },
            {
                // Claims downtime ending after the current sample.
                evidence: downtimeEvidence(
                    attestation.secretKey,
                    previous,
                    'boot-b',
                    acceptedAt,
                    acceptedAt + QUARANTINE_MS + 3_600_000,
                    'evidence-inconsistent'
                ),
                key: attestation.publicKey,
            },
            {
                evidence: valid,
                key: attestation.publicKey,
                sample: { ...current, ntpSynchronized: false },
            },
            {
                evidence: valid,
                key: attestation.publicKey,
                sample: { ...current, ntpOffsetMs: 60_000 },
            },
        ];
        for (const variant of variants) {
            const assessment = assessServerTime(
                previous,
                variant.sample ?? current,
                timePolicy,
                {
                    restartEvidence: variant.evidence,
                    downtimeAttestationPublicKey: variant.key,
                }
            );
            expect(assessment.status).toBe('suspect');
            expect(assessment.creditedElapsedMs).toBe(0);
        }
        // Replayed evidence identifier inside one chain is rejected even
        // when each segment is otherwise correctly signed.
        const dayMs = 24 * 60 * 60 * 1000;
        const first = {
            previous,
            current: timeSample(acceptedAt + 15 * dayMs, 0, 'boot-b'),
            restartEvidence: downtimeEvidence(
                attestation.secretKey,
                previous,
                'boot-b',
                acceptedAt,
                acceptedAt + 15 * dayMs,
                'evidence-replayed'
            ),
        };
        const secondPrevious = first.current;
        const second = {
            previous: secondPrevious,
            current: timeSample(acceptedAt + QUARANTINE_MS, 0, 'boot-c'),
            restartEvidence: downtimeEvidence(
                attestation.secretKey,
                secondPrevious,
                'boot-c',
                acceptedAt + 15 * dayMs,
                acceptedAt + QUARANTINE_MS,
                'evidence-replayed'
            ),
        };
        expect(
            assessQuarantineElapsed(
                receipt,
                [first, second],
                timePolicy,
                acceptedAt + QUARANTINE_MS,
                attestation.publicKey
            ).status
        ).toBe('suspect');
    });

    it('suspect segment or gap voids elapsed; re-acceptance restarts 30 days', () => {
        const deletion = signVaultTransition(
            authority.secretKey,
            quarantined,
            'delete'
        );
        const dayMs = 24 * 60 * 60 * 1000;
        const first = timeSegment(acceptedAt, 15 * dayMs);
        const suspectMiddle: QuarantineTimeSegment = {
            previous: first.current,
            current: timeSample(
                acceptedAt + QUARANTINE_MS,
                QUARANTINE_MS,
                'boot-a',
                { ntpSynchronized: false }
            ),
        };
        expect(() =>
            applyVaultTransition(
                quarantined,
                deletion,
                deleteOptions(
                    server.publicKey,
                    receipt,
                    acceptedAt + QUARANTINE_MS,
                    [first, suspectMiddle]
                )
            )
        ).toThrow(/trusted quarantine receipt/);

        const gapped = timeSegment(acceptedAt + dayMs, QUARANTINE_MS);
        expect(
            assessQuarantineElapsed(
                receipt,
                [gapped],
                timePolicy,
                acceptedAt + dayMs + QUARANTINE_MS
            ).status
        ).toBe('suspect');
        const discontinuous = [
            first,
            timeSegment(
                acceptedAt + 16 * dayMs,
                14 * dayMs,
                'boot-a',
                16 * dayMs
            ),
        ];
        expect(
            assessQuarantineElapsed(
                receipt,
                discontinuous,
                timePolicy,
                acceptedAt + QUARANTINE_MS
            ).status
        ).toBe('suspect');

        const reacceptedAt = acceptedAt + 40 * dayMs;
        const newReceipt = receiptFor(
            server.secretKey,
            quarantined,
            reacceptedAt
        );
        expect(() =>
            applyVaultTransition(
                quarantined,
                deletion,
                deleteOptions(
                    server.publicKey,
                    newReceipt,
                    reacceptedAt + QUARANTINE_MS - 1
                )
            )
        ).toThrow(/trusted quarantine receipt/);
        expect(
            applyVaultTransition(
                quarantined,
                deletion,
                deleteOptions(
                    server.publicKey,
                    newReceipt,
                    reacceptedAt + QUARANTINE_MS
                )
            ).state
        ).toBe('deleted');
    });

    it('invalid numeric time input always fails closed', () => {
        const previous = timeSample(acceptedAt, 100_000);
        const current = timeSample(acceptedAt + 10_000, 110_000);
        const invalidSamples: TrustedTimeSample[] = [
            { ...current, wallClockMs: Number.NaN },
            { ...current, wallClockMs: Number.POSITIVE_INFINITY },
            { ...current, wallClockMs: -1 },
            { ...current, wallClockMs: acceptedAt + 0.5 },
            { ...current, monotonicMs: Number.NaN },
            { ...current, monotonicMs: Number.POSITIVE_INFINITY },
            { ...current, monotonicMs: -1 },
            { ...current, ntpOffsetMs: Number.NaN },
            { ...current, ntpOffsetMs: Number.NEGATIVE_INFINITY },
            { ...current, bootId: '' },
            {
                ...current,
                ntpSynchronized: 'yes' as unknown as boolean,
            },
        ];
        for (const sample of invalidSamples) {
            const assessment = assessServerTime(previous, sample, timePolicy);
            expect(assessment.status).toBe('suspect');
            expect(assessment.creditedElapsedMs).toBe(0);
            expect(assessServerTime(sample, current, timePolicy).status).toBe(
                'suspect'
            );
        }
        const invalidPolicies: ServerTimePolicy[] = [
            { ...timePolicy, maxFutureJumpMs: Number.NaN },
            { ...timePolicy, maxBackwardJumpMs: Number.POSITIVE_INFINITY },
            { ...timePolicy, maxNtpOffsetMs: -1 },
            { ...timePolicy, maxRestartEvidenceToleranceMs: 0.5 },
        ];
        for (const policy of invalidPolicies) {
            expect(assessServerTime(previous, current, policy).status).toBe(
                'suspect'
            );
        }
        // Boundary-valid values stay accepted: negative NTP offset within
        // policy and fractional monotonic time.
        const boundary = assessServerTime(
            timeSample(acceptedAt, 100_000.25, 'boot-a', {
                ntpOffsetMs: -500,
            }),
            timeSample(acceptedAt + 10_000, 110_000.75, 'boot-a', {
                ntpOffsetMs: -500,
            }),
            timePolicy
        );
        expect(boundary.status).toBe('trusted');
        expect(boundary.creditedElapsedMs).toBeCloseTo(10_000.5);

        const deletion = signVaultTransition(
            authority.secretKey,
            quarantined,
            'delete'
        );
        for (const trustedNowMs of [
            Number.NaN,
            Number.POSITIVE_INFINITY,
            Number.NEGATIVE_INFINITY,
            -1,
            acceptedAt + QUARANTINE_MS + 0.5,
        ]) {
            expect(() =>
                applyVaultTransition(quarantined, deletion, {
                    ...deleteOptions(
                        server.publicKey,
                        receipt,
                        acceptedAt + QUARANTINE_MS
                    ),
                    trustedNowMs,
                })
            ).toThrow(/trusted quarantine receipt/);
        }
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

    it('changed deletion state requires internally verified chain evidence', () => {
        const quarantineTransition = signVaultTransition(
            deletionAuthority.secretKey,
            foundingDeletion,
            'quarantine'
        );
        const quarantined = applyVaultTransition(
            foundingDeletion,
            quarantineTransition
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
        // A caller-asserted high-water mark object proves nothing.
        expect(() =>
            acceptEncryptedRecoveryCheckpoint(kit, box, [h2], {
                verifiedDeletionHighWaterMark:
                    vaultDeletionHighWaterMark(quarantined),
            } as never)
        ).toThrow(/deletion state not verified/);
        const accepted = acceptEncryptedRecoveryCheckpoint(kit, box, [h2], {
            deletionChain: {
                founding: foundingDeletion,
                transitions: [quarantineTransition],
            },
        });
        expect(accepted.highWaterMark.seq).toBe(2);
        expect(accepted.deletionHighWaterMark.stateSeq).toBe(
            quarantined.stateSeq
        );
        expect(toHex(accepted.deletionHighWaterMark.stateHash)).toBe(
            toHex(quarantined.stateHash)
        );
    });

    it('deletion chain must pass the original anchor and end at checkpoint', () => {
        const quarantineTransition = signVaultTransition(
            deletionAuthority.secretKey,
            foundingDeletion,
            'quarantine'
        );
        const quarantined = applyVaultTransition(
            foundingDeletion,
            quarantineTransition
        );
        const cancelTransition = signVaultTransition(
            deletionAuthority.secretKey,
            quarantined,
            'cancel'
        );
        const cancelled = applyVaultTransition(quarantined, cancelTransition);
        // Kit anchored at the quarantined deletion state (seq 1).
        const anchoredKit = createRecoveryKit(
            owner.secretKey,
            owner.publicKey,
            hwm1,
            {
                vaultId: 'vault-a',
                signingEpoch: 1,
                independentPublicKey: independent.publicKey,
                deletionHighWaterMark: vaultDeletionHighWaterMark(quarantined),
            }
        );
        const changed = signCheckpoint(owner.secretKey, {
            ...anchoredKit.checkpoint,
            seq: hwm2.seq,
            headHash: hwm2.headHash,
            merkleRoot: hwm2.merkleRoot,
            deletionStateSeq: cancelled.stateSeq,
            deletionStateHash: cancelled.stateHash,
        });
        const box = encryptCheckpoint(anchoredKit.secret, changed);
        expect(
            acceptEncryptedRecoveryCheckpoint(anchoredKit, box, [h2], {
                deletionChain: {
                    founding: foundingDeletion,
                    transitions: [quarantineTransition, cancelTransition],
                },
            }).deletionHighWaterMark.stateSeq
        ).toBe(cancelled.stateSeq);
        // Chain ending before the checkpoint deletion state.
        expect(() =>
            acceptEncryptedRecoveryCheckpoint(anchoredKit, box, [h2], {
                deletionChain: {
                    founding: foundingDeletion,
                    transitions: [quarantineTransition],
                },
            })
        ).toThrow(/deletion state not verified/);
        // Chain under a different deletion authority never passes the
        // anchor pinned in the original checkpoint.
        const otherAuthority = generateSigningKeyPair();
        const otherFounding = createVaultLifecycle(
            'vault-a',
            otherAuthority.publicKey
        );
        const otherQuarantine = signVaultTransition(
            otherAuthority.secretKey,
            otherFounding,
            'quarantine'
        );
        const otherQuarantined = applyVaultTransition(
            otherFounding,
            otherQuarantine
        );
        const otherCancel = signVaultTransition(
            otherAuthority.secretKey,
            otherQuarantined,
            'cancel'
        );
        expect(() =>
            acceptEncryptedRecoveryCheckpoint(anchoredKit, box, [h2], {
                deletionChain: {
                    founding: otherFounding,
                    transitions: [otherQuarantine, otherCancel],
                },
            })
        ).toThrow(/deletion state not verified/);
        // Unchanged deletion state needs no chain evidence.
        const unchanged = signCheckpoint(owner.secretKey, {
            ...anchoredKit.checkpoint,
            seq: hwm2.seq,
            headHash: hwm2.headHash,
            merkleRoot: hwm2.merkleRoot,
        });
        expect(
            acceptEncryptedRecoveryCheckpoint(
                anchoredKit,
                encryptCheckpoint(anchoredKit.secret, unchanged),
                [h2]
            ).deletionHighWaterMark.stateSeq
        ).toBe(quarantined.stateSeq);
    });
});
