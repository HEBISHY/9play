const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export function utf8(value: string): Uint8Array {
    return encoder.encode(value);
}
export function fromUtf8(value: Uint8Array): string {
    return decoder.decode(value);
}
export function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let offset = 0;
    for (const part of parts) {
        out.set(part, offset);
        offset += part.length;
    }
    return out;
}
/** Unambiguous framing: every field is u32be length-prefixed. */
export function frame(parts: readonly Uint8Array[]): Uint8Array {
    const framed: Uint8Array[] = [];
    for (const part of parts) {
        const len = new Uint8Array(4);
        new DataView(len.buffer).setUint32(0, part.length, false);
        framed.push(len, part);
    }
    return concatBytes(framed);
}
export function u64be(value: number): Uint8Array {
    if (!Number.isSafeInteger(value) || value < 0)
        throw new Error('invalid u64');
    const out = new Uint8Array(8);
    new DataView(out.buffer).setBigUint64(0, BigInt(value), false);
    return out;
}
export function toHex(bytes: Uint8Array): string {
    return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export function fromHex(hex: string): Uint8Array {
    if (hex.length % 2 || !/^[0-9a-f]*$/i.test(hex))
        throw new Error('invalid hex');
    return Uint8Array.from({ length: hex.length / 2 }, (_, i) =>
        parseInt(hex.slice(i * 2, i * 2 + 2), 16)
    );
}
export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    return diff === 0;
}
export function randomBytes(length: number): Uint8Array {
    const out = new Uint8Array(length);
    globalThis.crypto.getRandomValues(out);
    return out;
}
export function assertLength(
    name: string,
    value: Uint8Array,
    length: number
): void {
    if (value.length !== length)
        throw new Error(`${name} must be ${length} bytes`);
}
