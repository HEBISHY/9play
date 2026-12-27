/**
 * Byte helpers for the cloud-sync trial core.
 * Adapted from PR #28 (libs/shared/sync-crypto/src/lib/bytes.ts) at 8cccb3f,
 * trimmed to what this trial uses, plus base64/base64url codecs that do not
 * depend on Node's Buffer so the same code runs in Electron and the browser.
 */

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
    if (!Number.isSafeInteger(value) || value < 0) {
        throw new Error('invalid u64');
    }
    // Written byte by byte instead of DataView.setBigUint64/BigInt
    // (ES2020), which the web production build's es2018 lib does not
    // declare. Output is byte-identical for every safe integer.
    const out = new Uint8Array(8);
    let remaining = value;
    for (let i = 7; i >= 0; i--) {
        out[i] = remaining % 256;
        remaining = Math.floor(remaining / 256);
    }
    return out;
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
    if (value.length !== length) {
        throw new Error(`${name} must be ${length} bytes`);
    }
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64URL =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function encodeBase64(bytes: Uint8Array, alphabet: string, pad: boolean): string {
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
        const a = bytes[i];
        const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
        const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
        out += alphabet[a >> 2];
        out += alphabet[((a & 3) << 4) | (b >> 4)];
        out += i + 1 < bytes.length ? alphabet[((b & 15) << 2) | (c >> 6)] : pad ? '=' : '';
        out += i + 2 < bytes.length ? alphabet[c & 63] : pad ? '=' : '';
    }
    return out;
}

function decodeBase64(text: string, alphabet: string): Uint8Array {
    const clean = text.replace(/=+$/, '');
    if (!clean || clean.length % 4 === 1) {
        throw new Error('invalid base64');
    }
    const values = new Map([...alphabet].map((ch, i) => [ch, i]));
    const out: number[] = [];
    let acc = 0;
    let bits = 0;
    for (const ch of clean) {
        const value = values.get(ch);
        if (value === undefined) {
            throw new Error('invalid base64');
        }
        acc = (acc << 6) | value;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            out.push((acc >> bits) & 0xff);
        }
    }
    return Uint8Array.from(out);
}

/** Standard base64 with padding (uploaded vault blob). */
export function toBase64(bytes: Uint8Array): string {
    return encodeBase64(bytes, B64, true);
}

export function fromBase64(text: string): Uint8Array {
    return decodeBase64(text, B64);
}

/** URL-safe base64 without padding (vault id, auth token). */
export function toBase64Url(bytes: Uint8Array): string {
    return encodeBase64(bytes, B64URL, false);
}

export function fromBase64Url(text: string): Uint8Array {
    return decodeBase64(text, B64URL);
}
