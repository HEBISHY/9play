import { equalBytes, frame, toHex, u64be, utf8 } from './bytes';
import { hash512, signMessage, verifyMessage } from './crypto';

export interface SignedRecord {
    recordId: string;
    version: number;
    previousHash: Uint8Array;
    ciphertextHash: Uint8Array;
    tombstone: boolean;
    signature: Uint8Array;
}
export interface ManifestHead {
    seq: number;
    previousHeadHash: Uint8Array;
    merkleRoot: Uint8Array;
    recordHashes: Uint8Array[];
    signature: Uint8Array;
}
export interface HighWaterMark {
    seq: number;
    headHash: Uint8Array;
    merkleRoot: Uint8Array;
}

export function recordSigningBytes(
    record: Omit<SignedRecord, 'signature'>
): Uint8Array {
    return frame([
        utf8('9play-sync/v1/record'),
        utf8(record.recordId),
        u64be(record.version),
        record.previousHash,
        record.ciphertextHash,
        Uint8Array.of(record.tombstone ? 1 : 0),
    ]);
}
export function signRecord(
    secretKey: Uint8Array,
    record: Omit<SignedRecord, 'signature'>
): SignedRecord {
    return {
        ...record,
        signature: signMessage(secretKey, recordSigningBytes(record)),
    };
}
export function recordHash(record: SignedRecord): Uint8Array {
    return hash512(frame([recordSigningBytes(record), record.signature]));
}
export function verifyRecord(
    publicKey: Uint8Array,
    record: SignedRecord
): boolean {
    return verifyMessage(
        publicKey,
        recordSigningBytes(record),
        record.signature
    );
}

export function merkleRoot(leaves: readonly Uint8Array[]): Uint8Array {
    if (!leaves.length) return hash512(utf8('9play-sync/v1/empty-merkle'));
    let level = leaves.map((leaf) => hash512(frame([utf8('leaf'), leaf])));
    while (level.length > 1) {
        const next: Uint8Array[] = [];
        for (let i = 0; i < level.length; i += 2) {
            next.push(
                hash512(
                    frame([utf8('node'), level[i], level[i + 1] ?? level[i]])
                )
            );
        }
        level = next;
    }
    return level[0];
}

function headSigningBytes(head: Omit<ManifestHead, 'signature'>): Uint8Array {
    return frame([
        utf8('9play-sync/v1/manifest'),
        u64be(head.seq),
        head.previousHeadHash,
        head.merkleRoot,
        ...head.recordHashes,
    ]);
}
export function signManifest(
    secretKey: Uint8Array,
    seq: number,
    previousHeadHash: Uint8Array,
    records: readonly SignedRecord[]
): ManifestHead {
    const recordHashes = records.map(recordHash);
    const unsigned = {
        seq,
        previousHeadHash,
        merkleRoot: merkleRoot(recordHashes),
        recordHashes,
    };
    return {
        ...unsigned,
        signature: signMessage(secretKey, headSigningBytes(unsigned)),
    };
}
export function headHash(head: ManifestHead): Uint8Array {
    return hash512(frame([headSigningBytes(head), head.signature]));
}
export function verifyManifest(
    publicKey: Uint8Array,
    head: ManifestHead
): boolean {
    return (
        equalBytes(head.merkleRoot, merkleRoot(head.recordHashes)) &&
        verifyMessage(publicKey, headSigningBytes(head), head.signature)
    );
}

/**
 * Accept a head only if it extends the trusted high-water mark.
 * Rollback, forks and broken chains are rejected, never silently merged.
 * A device with no HWM is TOFU: callers must surface that limit.
 */
export function acceptHead(
    publicKey: Uint8Array,
    hwm: HighWaterMark | null,
    chain: readonly ManifestHead[]
): HighWaterMark {
    if (!chain.length) throw new Error('empty manifest chain');
    let previousHash: Uint8Array | null = hwm?.headHash ?? null;
    let previousSeq = hwm?.seq ?? 0;
    for (const head of chain) {
        if (!verifyManifest(publicKey, head))
            throw new Error('invalid manifest signature/root');
        if (head.seq !== previousSeq + 1) {
            throw new Error(
                head.seq <= previousSeq
                    ? 'rollback detected'
                    : 'manifest chain gap/fork'
            );
        }
        if (previousHash && !equalBytes(head.previousHeadHash, previousHash)) {
            throw new Error('manifest fork detected');
        }
        previousHash = headHash(head);
        previousSeq = head.seq;
    }
    const last = chain[chain.length - 1];
    return {
        seq: last.seq,
        headHash: headHash(last),
        merkleRoot: last.merkleRoot,
    };
}
/**
 * Accept record content only after EVERY record's own signature verifies
 * and its hash is committed in the signed manifest. Manifest signature and
 * Merkle root alone never authorise record content. When ciphertexts are
 * supplied, each must hash to the signed ciphertextHash. Duplicate record
 * ids and uncommitted/missing records are rejected.
 */
export function acceptManifestRecords(
    publicKey: Uint8Array,
    head: ManifestHead,
    records: readonly SignedRecord[],
    ciphertexts?: ReadonlyMap<string, Uint8Array>
): readonly SignedRecord[] {
    if (!verifyManifest(publicKey, head))
        throw new Error('invalid manifest signature/root');
    if (records.length !== head.recordHashes.length)
        throw new Error('record count does not match manifest');
    const committed = new Set(head.recordHashes.map(toHex));
    const seenIds = new Set<string>();
    for (const record of records) {
        if (seenIds.has(record.recordId))
            throw new Error('duplicate record id');
        seenIds.add(record.recordId);
        if (!verifyRecord(publicKey, record))
            throw new Error(`invalid record signature: ${record.recordId}`);
        if (!committed.has(toHex(recordHash(record))))
            throw new Error(`record not committed: ${record.recordId}`);
        if (ciphertexts) {
            const ciphertext = ciphertexts.get(record.recordId);
            if (!ciphertext) throw new Error('missing record ciphertext');
            if (!equalBytes(hash512(ciphertext), record.ciphertextHash))
                throw new Error('ciphertext hash mismatch');
        }
    }
    return records;
}
export function hwmFingerprint(hwm: HighWaterMark): string {
    return `${hwm.seq}:${toHex(hwm.headHash).slice(0, 16)}`;
}
