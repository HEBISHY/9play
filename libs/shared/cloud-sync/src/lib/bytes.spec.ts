import { u64be } from './bytes';

function hex(bytes: Uint8Array): string {
    return Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}

describe('u64be', () => {
    // Vectors are the exact big-endian bytes the previous
    // DataView.setBigUint64 implementation produced; the manual
    // byte-wise version must stay byte-identical because these bytes
    // are part of the vault payload AAD.
    it.each([
        [0, '0000000000000000'],
        [1, '0000000000000001'],
        [255, '00000000000000ff'],
        [256, '0000000000000100'],
        [4294967295, '00000000ffffffff'],
        [4294967296, '0000000100000000'],
        [9007199254740991, '001fffffffffffff'],
    ])('encodes %i as %s', (value, expected) => {
        expect(hex(u64be(value))).toBe(expected);
    });

    it('rejects negative and unsafe values', () => {
        expect(() => u64be(-1)).toThrow('invalid u64');
        expect(() => u64be(1.5)).toThrow('invalid u64');
        expect(() => u64be(Number.MAX_SAFE_INTEGER + 1)).toThrow(
            'invalid u64'
        );
    });
});
