import { equalBytes, frame, utf8 } from './bytes';

export const NORMALIZATION_VERSION = 1;
const ENDPOINTS = new Set(['get.php', 'player_api.php', 'panel_api.php']);

/**
 * Exact credential bytes are created once and shared by the vault anchor
 * and OPAQUE. Leading/trailing whitespace is part of username/password
 * identity (approved option A); only blank or whitespace-only values reject.
 */
export interface AnchorInput {
    normalizedServer: string;
    username: string;
    password: string;
    usernameBytes: Uint8Array;
    passwordBytes: Uint8Array;
}

export function createAnchorInput(
    normalizedServer: string,
    username: string,
    password: string
): AnchorInput {
    if (!username.trim() || !password.trim()) {
        throw new Error('username and password are required');
    }
    return Object.freeze({
        normalizedServer,
        username,
        password,
        usernameBytes: utf8(username),
        passwordBytes: utf8(password),
    });
}

export function assertAnchorCredentialBytes(anchor: AnchorInput): void {
    if (
        !anchor.username.trim() ||
        !anchor.password.trim() ||
        !equalBytes(anchor.usernameBytes, utf8(anchor.username)) ||
        !equalBytes(anchor.passwordBytes, utf8(anchor.password))
    ) {
        throw new Error('credential bytes do not match exact credentials');
    }
}

function reject(message: string): never {
    throw new Error(`invalid server address: ${message}`);
}

function normalizePath(rawPath: string): string {
    const segments: string[] = [];
    for (const raw of rawPath.split('/')) {
        if (!raw || raw === '.') continue;
        if (raw === '..') {
            segments.pop();
            continue;
        }
        let decoded: string;
        try {
            decoded = decodeURIComponent(raw);
        } catch {
            reject('bad percent encoding');
        }
        // Unicode canonicalisation: NFC so canonically-equivalent spellings
        // (e.g. precomposed vs combining marks) map to one identity, while
        // compatibility-distinct characters stay distinct (no NFKC folding).
        const segment = decoded.normalize('NFC');
        if (
            segment.includes('/') ||
            segment.includes('\\') ||
            [...segment].some((c) => {
                const cp = c.codePointAt(0) ?? 0;
                return cp < 0x20 || cp === 0x7f;
            })
        ) {
            reject('bad path segment');
        }
        // Re-encode as UTF-8 bytes: every byte outside the allowed ASCII set
        // becomes %XX. Encoding by UTF-16 code unit would corrupt multi-byte
        // characters (Arabic, CJK, astral planes) and collide identities.
        const allowed = /^[A-Za-z0-9\-._~!$&'()*+,;=:@]$/;
        let encoded = '';
        for (const ch of segment) {
            if (allowed.test(ch)) {
                encoded += ch;
            } else {
                for (const byte of utf8(ch)) {
                    encoded += `%${byte
                        .toString(16)
                        .toUpperCase()
                        .padStart(2, '0')}`;
                }
            }
        }
        segments.push(encoded);
    }
    if (
        segments.length &&
        ENDPOINTS.has(segments[segments.length - 1].toLowerCase())
    ) {
        segments.pop();
    }
    return segments.length ? `/${segments.join('/')}` : '';
}

function normalizeHost(hostname: string): string {
    let host = hostname.toLowerCase().replace(/^\[(.*)\]$/, '$1');
    if (host.endsWith('.')) host = host.slice(0, -1);
    if (!host || host.includes('%')) reject('bad host'); // also rejects IPv6 zone ids
    if (/^[0-9.]+$/.test(host)) {
        const parts = host.split('.');
        if (
            parts.length !== 4 ||
            parts.some(
                (p) => !/^(0|[1-9][0-9]{0,2})$/.test(p) || Number(p) > 255
            )
        ) {
            reject('non-canonical IPv4');
        }
        return host;
    }
    if (/^[0-9]+$/.test(host) || /^0x[0-9a-f]+$/i.test(host))
        reject('numeric host form');
    return host; // URL parser already applied IDNA/punycode and IPv6 canonicalisation.
}

/**
 * Normalisation v1: scheme dropped (approved plan: anchor without scheme),
 * only the scheme's own default port dropped (http:80, https:443). A
 * non-default port for the scheme is kept, so http://host:443 and
 * https://host:80 do NOT collide with the bare host or each other — no
 * approved decision merges distinct endpoints. www kept, mirrors are
 * different vaults. A bare host without scheme is rejected (open decision).
 */
export function normalizeServerAddress(rawInput: string): string {
    const input = rawInput.trim();
    if (!input || /\s/.test(input)) reject('empty or contains whitespace');
    let url: URL;
    try {
        url = new URL(input);
    } catch {
        reject('unparseable or missing scheme');
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') reject('scheme');
    if (url.username || url.password) reject('embedded credentials');
    // Reject non-canonical numeric IPv4 forms BEFORE the URL parser rewrites
    // them (010.0.0.1, 2130706433, 0x7f000001 would silently canonicalise).
    const authority = input.slice(input.indexOf('://') + 3).split(/[/?#]/)[0];
    const rawHost = authority.startsWith('[')
        ? authority.slice(0, authority.indexOf(']') + 1)
        : authority.split(':')[0];
    if (/^[0-9.]+$/.test(rawHost) || /^0x[0-9a-f]+$/i.test(rawHost)) {
        const parts = rawHost.split('.');
        if (
            parts.length !== 4 ||
            parts.some(
                (part) =>
                    !/^(0|[1-9][0-9]{0,2})$/.test(part) || Number(part) > 255
            )
        ) {
            reject('non-canonical IPv4');
        }
    }
    if (url.hash) reject('fragment');
    const path = normalizePath(url.pathname);
    const lastSegment = url.pathname
        .split('/')
        .filter(Boolean)
        .pop()
        ?.toLowerCase();
    const isEndpoint = !!lastSegment && ENDPOINTS.has(lastSegment);
    if (url.search && !isEndpoint) reject('query outside endpoint');
    const host = normalizeHost(url.hostname);
    // URL parser already strips the scheme-default port; any port still
    // present is non-default for this scheme and part of the identity.
    const port = url.port ? `:${url.port}` : '';
    const bracketed = host.includes(':') ? `[${host}]` : host;
    return `${bracketed}${port}${path}`;
}

/** Parse an Xtream endpoint URL locally; it never leaves the device. */
export function parseEndpointAnchor(rawInput: string): AnchorInput {
    const input = rawInput.trim();
    let url: URL;
    try {
        url = new URL(input);
    } catch {
        reject('unparseable endpoint');
    }
    const params = new URLSearchParams(url.search);
    const usernames = params.getAll('username');
    const passwords = params.getAll('password');
    if (usernames.length !== 1 || passwords.length !== 1) {
        reject('endpoint must carry exactly one username and password');
    }
    return createAnchorInput(
        normalizeServerAddress(input),
        usernames[0],
        passwords[0]
    );
}

/**
 * Local-only weak-password gate. Assessment uses the trimmed core only so
 * surrounding spaces cannot disguise a weak password; the exact password
 * bytes used for identity and OPAQUE are never trimmed or replaced.
 */
export function assertPasswordNotSeverelyWeak(password: string): void {
    const value = password.trim();
    const weak =
        value.length < 6 ||
        /^[0-9]{1,6}$/.test(value) ||
        /^(.)\1+$/.test(value) ||
        /^(012345|123456|234567|345678|456789|654321|password|qwerty|admin|letmein)/i.test(
            value
        ) ||
        /^(19|20)[0-9]{2}$/.test(value);
    if (weak) throw new Error('password too weak for cloud sync');
}

export function anchorInputBytes(anchor: AnchorInput): Uint8Array {
    assertAnchorCredentialBytes(anchor);
    assertPasswordNotSeverelyWeak(anchor.password);
    return frame([
        utf8('9PLAY-sync-anchor-v1'),
        utf8('xtream'),
        utf8(anchor.normalizedServer),
        anchor.usernameBytes,
        anchor.passwordBytes,
    ]);
}
