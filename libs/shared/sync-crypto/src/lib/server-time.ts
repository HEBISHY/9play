import { equalBytes, frame, u64be, utf8 } from './bytes';
import { hash512, verifyMessage } from './crypto';

export const QUARANTINE_MS = 30 * 24 * 60 * 60 * 1000;

export interface TrustedTimeSample {
    wallClockMs: number;
    monotonicMs: number;
    bootId: string;
    ntpSynchronized: boolean;
    ntpOffsetMs: number;
}

export interface ServerTimePolicy {
    maxFutureJumpMs: number;
    maxBackwardJumpMs: number;
    maxNtpOffsetMs: number;
    /**
     * Tolerance when matching signed downtime evidence against the observed
     * wall-clock delta. This is not an allowance for unproven restart time:
     * without valid evidence a restart credits zero elapsed time.
     */
    maxRestartEvidenceToleranceMs: number;
}

export interface ServerTimeAssessment {
    status: 'trusted' | 'suspect';
    reason: string;
    wallDeltaMs: number;
    /**
     * Elapsed time actually proved by this segment: the monotonic delta
     * within one boot, or the evidenced downtime across a restart. Zero
     * whenever the segment is suspect.
     */
    creditedElapsedMs: number;
}

/**
 * Signed downtime evidence format. This library only defines and verifies
 * evidence against a pinned attestation public key; it contains no
 * attestation private key and exports no evidence-issuing operation. If no
 * trusted attestation source exists in a deployment, every restart during
 * quarantine is unproven, credits zero time, and the quarantine must be
 * re-accepted with a new receipt for a full new 30 days.
 */
export interface RestartDowntimeEvidence {
    /** Unique identifier; reuse inside one quarantine chain is rejected. */
    evidenceId: string;
    previousBootId: string;
    currentBootId: string;
    /** Hash of the last trusted sample before the restart. */
    previousSampleHash: Uint8Array;
    downtimeStartedAtMs: number;
    downtimeEndedAtMs: number;
    signature: Uint8Array;
}

export interface AssessServerTimeOptions {
    restartEvidence?: RestartDowntimeEvidence;
    downtimeAttestationPublicKey?: Uint8Array;
}

/** One link of the connected trusted-time chain covering a quarantine. */
export interface QuarantineTimeSegment {
    previous: TrustedTimeSample;
    current: TrustedTimeSample;
    restartEvidence?: RestartDowntimeEvidence;
}

export interface QuarantineElapsedAssessment {
    status: 'trusted' | 'suspect';
    reason: string;
    creditedElapsedMs: number;
}

export function isNonNegativeSafeInteger(value: unknown): value is number {
    return (
        typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    );
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

function isValidTimeSample(sample: TrustedTimeSample): boolean {
    return (
        !!sample &&
        typeof sample === 'object' &&
        isNonNegativeSafeInteger(sample.wallClockMs) &&
        isFiniteNumber(sample.monotonicMs) &&
        sample.monotonicMs >= 0 &&
        typeof sample.bootId === 'string' &&
        sample.bootId.length > 0 &&
        typeof sample.ntpSynchronized === 'boolean' &&
        isFiniteNumber(sample.ntpOffsetMs)
    );
}

function isValidTimePolicy(policy: ServerTimePolicy): boolean {
    return (
        !!policy &&
        typeof policy === 'object' &&
        isNonNegativeSafeInteger(policy.maxFutureJumpMs) &&
        isNonNegativeSafeInteger(policy.maxBackwardJumpMs) &&
        isNonNegativeSafeInteger(policy.maxNtpOffsetMs) &&
        isNonNegativeSafeInteger(policy.maxRestartEvidenceToleranceMs)
    );
}

/** Canonical hash binding downtime evidence to one trusted sample. */
export function trustedTimeSampleHash(sample: TrustedTimeSample): Uint8Array {
    if (!isValidTimeSample(sample)) throw new Error('invalid time sample');
    return hash512(
        frame([
            utf8('9play-sync/v1/trusted-time-sample'),
            u64be(sample.wallClockMs),
            utf8(String(sample.monotonicMs)),
            utf8(sample.bootId),
            utf8(sample.ntpSynchronized ? 'ntp-synchronized' : 'ntp-lost'),
            utf8(String(sample.ntpOffsetMs)),
        ])
    );
}

export function restartDowntimeEvidenceBytes(
    evidence: Omit<RestartDowntimeEvidence, 'signature'>
): Uint8Array {
    return frame([
        utf8('9play-sync/v1/restart-downtime-evidence'),
        utf8(evidence.evidenceId),
        utf8(evidence.previousBootId),
        utf8(evidence.currentBootId),
        evidence.previousSampleHash,
        u64be(evidence.downtimeStartedAtMs),
        u64be(evidence.downtimeEndedAtMs),
    ]);
}

function verifiedDowntimeMs(
    previous: TrustedTimeSample,
    current: TrustedTimeSample,
    wallDeltaMs: number,
    policy: ServerTimePolicy,
    options: AssessServerTimeOptions
): number | null {
    const evidence = options.restartEvidence;
    const attestationKey = options.downtimeAttestationPublicKey;
    if (
        !evidence ||
        typeof evidence !== 'object' ||
        typeof evidence.evidenceId !== 'string' ||
        evidence.evidenceId.length === 0 ||
        evidence.previousBootId !== previous.bootId ||
        evidence.currentBootId !== current.bootId ||
        !(evidence.previousSampleHash instanceof Uint8Array) ||
        evidence.previousSampleHash.length !== 64 ||
        !equalBytes(
            evidence.previousSampleHash,
            trustedTimeSampleHash(previous)
        ) ||
        !isNonNegativeSafeInteger(evidence.downtimeStartedAtMs) ||
        !isNonNegativeSafeInteger(evidence.downtimeEndedAtMs) ||
        evidence.downtimeStartedAtMs < previous.wallClockMs ||
        evidence.downtimeEndedAtMs < evidence.downtimeStartedAtMs ||
        evidence.downtimeEndedAtMs > current.wallClockMs ||
        !(evidence.signature instanceof Uint8Array) ||
        evidence.signature.length !== 64 ||
        !(attestationKey instanceof Uint8Array) ||
        attestationKey.length !== 32
    ) {
        return null;
    }
    const downtimeMs =
        evidence.downtimeEndedAtMs - evidence.downtimeStartedAtMs;
    if (
        !Number.isSafeInteger(downtimeMs) ||
        downtimeMs > wallDeltaMs + policy.maxRestartEvidenceToleranceMs ||
        !verifyMessage(
            attestationKey,
            restartDowntimeEvidenceBytes(evidence),
            evidence.signature
        )
    ) {
        return null;
    }
    return downtimeMs;
}

/**
 * Assess server wall-clock movement against monotonic time and NTP state.
 * The jump limit is an operational policy derived from the deployment:
 * maximum NTP offset + expected drift + scheduling/suspend delay + margin.
 * A wall-clock increase across a restart (different bootId) is never by
 * itself proof that time passed: without signed downtime evidence verified
 * against a pinned attestation key, the segment is suspect and credits
 * zero elapsed time, however small the increase. Suspect time fails closed
 * for final deletion. Recovery is an operator process: repair NTP/host
 * time, record the incident, establish a new trusted baseline, and
 * re-accept the quarantine with a new receipt for a full new 30 days
 * whenever 30 trusted days cannot be proved. Old receipts are never
 * rewritten. A malicious operator controlling the clock and the receipt
 * and attestation keys together is outside this mechanism; preventing that
 * needs an independent timestamp authority or witnesses, a separate
 * decision. Invalid numeric input (NaN, Infinity, negative or fractional
 * values where the field forbids them) is suspect, never trusted.
 */
export function assessServerTime(
    previous: TrustedTimeSample,
    current: TrustedTimeSample,
    policy: ServerTimePolicy,
    options: AssessServerTimeOptions = {}
): ServerTimeAssessment {
    const suspect = (
        reason: string,
        wallDeltaMs = 0
    ): ServerTimeAssessment => ({
        status: 'suspect',
        reason,
        wallDeltaMs,
        creditedElapsedMs: 0,
    });
    if (
        !isValidTimeSample(previous) ||
        !isValidTimeSample(current) ||
        !isValidTimePolicy(policy)
    ) {
        return suspect('invalid time sample or policy');
    }
    const wallDeltaMs = current.wallClockMs - previous.wallClockMs;
    if (!Number.isSafeInteger(wallDeltaMs)) {
        return suspect('wall-clock delta out of range');
    }
    if (
        !previous.ntpSynchronized ||
        Math.abs(previous.ntpOffsetMs) > policy.maxNtpOffsetMs ||
        !current.ntpSynchronized ||
        Math.abs(current.ntpOffsetMs) > policy.maxNtpOffsetMs
    ) {
        return suspect('NTP not synchronized within policy', wallDeltaMs);
    }
    if (current.bootId === previous.bootId) {
        const monotonicDeltaMs = current.monotonicMs - previous.monotonicMs;
        if (!Number.isFinite(monotonicDeltaMs) || monotonicDeltaMs < 0) {
            return suspect('monotonic clock moved backwards', wallDeltaMs);
        }
        const unexplained = wallDeltaMs - monotonicDeltaMs;
        if (unexplained > policy.maxFutureJumpMs) {
            return suspect('unexplained future wall-clock jump', wallDeltaMs);
        }
        if (unexplained < -policy.maxBackwardJumpMs) {
            return suspect('unexplained backward wall-clock jump', wallDeltaMs);
        }
        return {
            status: 'trusted',
            reason: 'within policy',
            wallDeltaMs,
            creditedElapsedMs: monotonicDeltaMs,
        };
    }
    if (wallDeltaMs < -policy.maxBackwardJumpMs) {
        return suspect(
            'wall clock moved backwards across restart',
            wallDeltaMs
        );
    }
    const downtimeMs = verifiedDowntimeMs(
        previous,
        current,
        wallDeltaMs,
        policy,
        options
    );
    if (downtimeMs === null) {
        return suspect('unproven time across restart', wallDeltaMs);
    }
    return {
        status: 'trusted',
        reason: 'restart downtime evidenced',
        wallDeltaMs,
        creditedElapsedMs: downtimeMs,
    };
}

function sameTimeSample(a: TrustedTimeSample, b: TrustedTimeSample): boolean {
    return (
        isValidTimeSample(a) &&
        isValidTimeSample(b) &&
        a.wallClockMs === b.wallClockMs &&
        a.monotonicMs === b.monotonicMs &&
        a.bootId === b.bootId &&
        a.ntpSynchronized === b.ntpSynchronized &&
        a.ntpOffsetMs === b.ntpOffsetMs
    );
}

/**
 * Verify a connected trusted-time chain covering a quarantine from its
 * acceptance receipt to `trustedNowMs`. Every segment must be trusted
 * (monotonic proof within one boot, or evidenced downtime across a
 * restart), segments must join without gaps, downtime evidence identifiers
 * must not repeat, and only credited elapsed time counts toward the 30
 * days. Any suspect segment, gap, or chain not starting exactly at the
 * receipt makes the whole elapsed claim suspect: the quarantine must be
 * re-accepted with a new receipt and a full new 30 trusted days.
 */
export function assessQuarantineElapsed(
    receipt: { acceptedAtMs: number },
    chain: readonly QuarantineTimeSegment[],
    policy: ServerTimePolicy,
    trustedNowMs: number,
    downtimeAttestationPublicKey?: Uint8Array
): QuarantineElapsedAssessment {
    const suspect = (reason: string): QuarantineElapsedAssessment => ({
        status: 'suspect',
        reason,
        creditedElapsedMs: 0,
    });
    if (
        !receipt ||
        !isNonNegativeSafeInteger(receipt.acceptedAtMs) ||
        !isNonNegativeSafeInteger(trustedNowMs) ||
        trustedNowMs < receipt.acceptedAtMs ||
        !Array.isArray(chain) ||
        chain.length === 0 ||
        !isValidTimePolicy(policy)
    ) {
        return suspect('invalid quarantine time chain');
    }
    if (
        !isValidTimeSample(chain[0].previous) ||
        chain[0].previous.wallClockMs !== receipt.acceptedAtMs
    ) {
        return suspect('time chain does not start at acceptance receipt');
    }
    const seenEvidenceIds = new Set<string>();
    let creditedElapsedMs = 0;
    for (let i = 0; i < chain.length; i++) {
        const segment = chain[i];
        if (
            !segment ||
            !isValidTimeSample(segment.previous) ||
            !isValidTimeSample(segment.current) ||
            (i > 0 && !sameTimeSample(chain[i - 1].current, segment.previous))
        ) {
            return suspect('gap in quarantine time chain');
        }
        if (segment.restartEvidence) {
            const evidenceId = segment.restartEvidence.evidenceId;
            if (
                typeof evidenceId !== 'string' ||
                seenEvidenceIds.has(evidenceId)
            ) {
                return suspect('replayed downtime evidence');
            }
            seenEvidenceIds.add(evidenceId);
        }
        const assessment = assessServerTime(
            segment.previous,
            segment.current,
            policy,
            {
                restartEvidence: segment.restartEvidence,
                downtimeAttestationPublicKey,
            }
        );
        if (assessment.status !== 'trusted') {
            return suspect(assessment.reason);
        }
        creditedElapsedMs += assessment.creditedElapsedMs;
        if (!Number.isFinite(creditedElapsedMs)) {
            return suspect('credited elapsed time out of range');
        }
    }
    if (chain[chain.length - 1].current.wallClockMs !== trustedNowMs) {
        return suspect('time chain does not end at trusted now');
    }
    if (creditedElapsedMs < QUARANTINE_MS) {
        return {
            status: 'suspect',
            reason: 'quarantine period not proved',
            creditedElapsedMs,
        };
    }
    return {
        status: 'trusted',
        reason: 'quarantine period proved',
        creditedElapsedMs,
    };
}
