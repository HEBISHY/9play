/**
 * 9PLAY cloud-sync trial Worker: opaque encrypted-vault store on D1.
 *
 * Implements exactly the contract assumed by
 * libs/shared/cloud-sync/src/lib/client.ts:
 *   GET    /v1/vaults/{vaultId}  -> 200 {version, payload}
 *   PUT    /v1/vaults/{vaultId}     {expectedVersion, payload}
 *                                 -> 200 {version} | 409 {currentVersion}
 *   DELETE /v1/vaults/{vaultId}  -> 204
 * Every vault request carries `Authorization: Bearer <authToken>`.
 *
 * The server only ever sees vaultId, the authToken (stored solely as its
 * SHA-256 hex digest), and the opaque base64 ciphertext blob. It never
 * sees plaintext, the encryption key, or the subscription triple.
 *
 * Decisions where client.ts is silent (also documented in ../README.md):
 * - Creation is PUT with expectedVersion 0 on a missing vault -> version 1.
 * - PUT with expectedVersion > 0 on a missing vault -> 409 {currentVersion: 0}.
 * - A wrong authToken on an existing vault returns the exact same 404 body
 *   as a missing vault, so an unauthenticated caller cannot probe whether
 *   a vault exists. 401 is reserved for a missing/malformed Authorization
 *   header, which reveals nothing about any vault.
 * - Malformed input (bad JSON, bad fields, bad vaultId shape) -> 400.
 *
 * Nothing sensitive is logged: this module contains no logging calls at
 * all, so auth tokens and payloads cannot reach Worker logs.
 *
 * CORS: the packaged Electron app loads its renderer with loadFile(), so
 * fetch() from the renderer carries the serialized opaque origin "null"
 * and Chromium sends a preflight for the Authorization header. Exactly
 * that one origin is allowed (never "*"): preflights for the vault
 * routes get a narrow allow-list, and every response to an Origin: null
 * request carries Access-Control-Allow-Origin: null plus Vary: Origin.
 * CORS is not the vault's protection and is not treated as such. This
 * grant is NOT specific to the 9PLAY app: every source with an opaque
 * origin serializes to "null" — local file:// pages, data: documents,
 * and sandboxed iframes (without allow-same-origin) on any external
 * website included — and all of them receive the same grant and can
 * read response bodies (verified in Chromium from a sandboxed iframe
 * on an external page). Without the token that only exposes generic
 * responses (health, 401, and the same 404 as a missing vault);
 * reading or changing an existing vault still requires the bearer
 * token derived from the subscription password, and the payload stays
 * ciphertext the server cannot decrypt. No cookies are used, so no
 * credentialed CORS mode is enabled.
 */

/** Serialized opaque origin: packaged Electron renderer, local files,
 * data: documents and sandboxed iframes all present this same value. */
const ALLOWED_ORIGIN = 'null';
const CORS_ALLOW_METHODS = 'GET, PUT, DELETE';
const CORS_ALLOW_HEADERS = 'Authorization, Content-Type';
const CORS_ALLOWED_REQUEST_HEADERS = new Set(['authorization', 'content-type']);
const CORS_MAX_AGE_SECONDS = '600';

/** Max decoded ciphertext size accepted: 1 MiB. */
export const MAX_PAYLOAD_BYTES = 1024 * 1024;
/** Base64 length that decodes to MAX_PAYLOAD_BYTES (with padding). */
const MAX_PAYLOAD_B64_LENGTH = Math.ceil(MAX_PAYLOAD_BYTES / 3) * 4;
/** Whole JSON body cap: payload plus small field overhead. */
const MAX_BODY_BYTES = MAX_PAYLOAD_B64_LENGTH + 4096;
/** nonce (24) + Poly1305 tag (16): smallest blob payload.ts can produce. */
const MIN_PAYLOAD_BYTES = 40;

const RATE_WINDOW_MS = 60_000;
const DEFAULT_RATE_LIMIT_IP_PER_MIN = 120;
const DEFAULT_RATE_LIMIT_VAULT_PER_MIN = 300;

// vaultId is base64url(16 bytes) = 22 chars; accept a small range around it.
const VAULT_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
// authToken is base64url(32 bytes) = 43 chars; accept a small range.
const AUTH_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,256}$/;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

function jsonResponse(status, body, extraHeaders = {}) {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            ...extraHeaders,
        },
    });
}

/** Identical body for "missing" and "wrong token": no existence oracle. */
function notFound() {
    return jsonResponse(404, { error: 'not_found' });
}

function badRequest() {
    return jsonResponse(400, { error: 'bad_request' });
}

async function sha256Hex(text) {
    const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(text)
    );
    return [...new Uint8Array(digest)]
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('');
}

/** Constant-time equality for equal-length hex digests. */
function timingSafeEqualHex(a, b) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
        diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return diff === 0;
}

const ZERO_HASH = '0'.repeat(64);

/**
 * Fixed-window counter in D1 (shared across isolates, unlike isolate
 * memory). Returns the bucket's count in the current window.
 * One upsert per bucket per request; stale windows are pruned
 * opportunistically when a fresh IP window opens (count === 1).
 */
async function consumeRateLimit(db, key, nowMs) {
    const windowStart = Math.floor(nowMs / RATE_WINDOW_MS) * RATE_WINDOW_MS;
    const row = await db
        .prepare(
            `INSERT INTO rate_limits (key, window_start, count)
             VALUES (?, ?, 1)
             ON CONFLICT(key) DO UPDATE SET
                 count = CASE WHEN rate_limits.window_start = excluded.window_start
                              THEN rate_limits.count + 1 ELSE 1 END,
                 window_start = excluded.window_start
             RETURNING count`
        )
        .bind(key, windowStart)
        .first();
    return row?.count ?? Number.POSITIVE_INFINITY;
}

async function pruneRateLimits(db, nowMs) {
    await db
        .prepare('DELETE FROM rate_limits WHERE window_start < ?')
        .bind(nowMs - 60 * RATE_WINDOW_MS)
        .run();
}

function parseLimit(value, fallback) {
    const parsed = Number.parseInt(value, 10);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

async function fetchVault(db, vaultId) {
    return db
        .prepare(
            'SELECT vault_id, auth_hash, payload, version, updated_at ' +
                'FROM vaults WHERE vault_id = ?'
        )
        .bind(vaultId)
        .first();
}

/** True only when the row exists and the token hash matches it. */
function isAuthorized(row, authHash) {
    // Compare even when the row is missing so timing does not reveal it.
    const matches = timingSafeEqualHex(row?.auth_hash ?? ZERO_HASH, authHash);
    return row !== null && matches;
}

async function handleGet(db, vaultId, authHash) {
    const row = await fetchVault(db, vaultId);
    if (!isAuthorized(row, authHash)) return notFound();
    return jsonResponse(200, { version: row.version, payload: row.payload });
}

async function handleDelete(db, vaultId, authHash) {
    // Single statement keyed by id + auth hash: missing vault and wrong
    // token are indistinguishable, and there is no check-then-delete race.
    const result = await db
        .prepare('DELETE FROM vaults WHERE vault_id = ? AND auth_hash = ?')
        .bind(vaultId, authHash)
        .run();
    if (result.meta.changes !== 1) return notFound();
    return new Response(null, {
        status: 204,
        headers: { 'Cache-Control': 'no-store' },
    });
}

async function handlePut(request, db, vaultId, authHash, nowMs) {
    const contentLength = Number(request.headers.get('Content-Length'));
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
        return jsonResponse(413, { error: 'payload_too_large' });
    }
    let body;
    try {
        const text = await request.text();
        if (text.length > MAX_BODY_BYTES) {
            return jsonResponse(413, { error: 'payload_too_large' });
        }
        body = JSON.parse(text);
    } catch {
        return badRequest();
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return badRequest();
    }
    const { expectedVersion, payload } = body;
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) {
        return badRequest();
    }
    if (typeof payload !== 'string' || !BASE64_PATTERN.test(payload)) {
        return badRequest();
    }
    if (payload.length > MAX_PAYLOAD_B64_LENGTH) {
        return jsonResponse(413, { error: 'payload_too_large' });
    }
    const decodedBytes =
        Math.floor((payload.length * 3) / 4) -
        (payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0);
    if (decodedBytes > MAX_PAYLOAD_BYTES) {
        return jsonResponse(413, { error: 'payload_too_large' });
    }
    if (decodedBytes < MIN_PAYLOAD_BYTES) return badRequest();

    const row = await fetchVault(db, vaultId);

    if (row === null) {
        if (expectedVersion !== 0) {
            return jsonResponse(409, {
                error: 'version_conflict',
                currentVersion: 0,
            });
        }
        // Create: first writer claims the vaultId. ON CONFLICT DO NOTHING
        // makes concurrent creates safe; the loser re-reads and gets the
        // same answer as any later writer (409 if it holds the token,
        // 404 if it does not).
        const insert = await db
            .prepare(
                `INSERT INTO vaults (vault_id, auth_hash, payload, version, updated_at)
                 VALUES (?, ?, ?, 1, ?)
                 ON CONFLICT(vault_id) DO NOTHING`
            )
            .bind(vaultId, authHash, payload, nowMs)
            .run();
        if (insert.meta.changes === 1) {
            return jsonResponse(200, { version: 1 });
        }
        const raced = await fetchVault(db, vaultId);
        if (!isAuthorized(raced, authHash)) return notFound();
        return jsonResponse(409, {
            error: 'version_conflict',
            currentVersion: raced.version,
        });
    }

    if (!isAuthorized(row, authHash)) return notFound();
    if (row.version !== expectedVersion) {
        return jsonResponse(409, {
            error: 'version_conflict',
            currentVersion: row.version,
        });
    }
    // Atomic compare-and-swap on (vault_id, version, auth_hash).
    const update = await db
        .prepare(
            `UPDATE vaults
             SET payload = ?, version = version + 1, updated_at = ?
             WHERE vault_id = ? AND version = ? AND auth_hash = ?`
        )
        .bind(payload, nowMs, vaultId, expectedVersion, authHash)
        .run();
    if (update.meta.changes === 1) {
        return jsonResponse(200, { version: expectedVersion + 1 });
    }
    // Lost a race between the read and the update: report fresh state.
    const fresh = await fetchVault(db, vaultId);
    if (!isAuthorized(fresh, authHash)) return notFound();
    return jsonResponse(409, {
        error: 'version_conflict',
        currentVersion: fresh.version,
    });
}

export async function handleRequest(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/healthz') {
        if (request.method !== 'GET') {
            return jsonResponse(405, { error: 'method_not_allowed' });
        }
        return jsonResponse(200, { ok: true });
    }

    const match = /^\/v1\/vaults\/([^/]+)$/.exec(url.pathname);
    if (!match) return notFound();
    if (!['GET', 'PUT', 'DELETE'].includes(request.method)) {
        return jsonResponse(405, { error: 'method_not_allowed' });
    }

    let vaultId;
    try {
        vaultId = decodeURIComponent(match[1]);
    } catch {
        return badRequest();
    }
    if (!VAULT_ID_PATTERN.test(vaultId)) return badRequest();

    const authorization = request.headers.get('Authorization') ?? '';
    const tokenMatch = /^Bearer ([^ ]+)$/.exec(authorization);
    if (!tokenMatch || !AUTH_TOKEN_PATTERN.test(tokenMatch[1])) {
        return jsonResponse(401, { error: 'unauthorized' });
    }
    const authHash = await sha256Hex(tokenMatch[1]);

    const db = env.DB;
    const nowMs = Date.now();
    // CF-Connecting-IP is set by Cloudflare's edge and cannot be spoofed
    // by the client. Outside Cloudflare it is absent and all callers
    // share the "unknown" bucket (documented; per-vault limit still
    // applies).
    const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    const ipLimit = parseLimit(
        env.RATE_LIMIT_IP_PER_MIN,
        DEFAULT_RATE_LIMIT_IP_PER_MIN
    );
    const vaultLimit = parseLimit(
        env.RATE_LIMIT_VAULT_PER_MIN,
        DEFAULT_RATE_LIMIT_VAULT_PER_MIN
    );
    const ipCount = await consumeRateLimit(db, `ip:${ip}`, nowMs);
    if (ipCount === 1) {
        await pruneRateLimits(db, nowMs).catch(() => undefined);
    }
    const vaultCount = await consumeRateLimit(
        db,
        `vault:${vaultId}`,
        nowMs
    );
    if (ipCount > ipLimit || vaultCount > vaultLimit) {
        return jsonResponse(
            429,
            { error: 'rate_limited' },
            { 'Retry-After': '60' }
        );
    }

    if (request.method === 'GET') return handleGet(db, vaultId, authHash);
    if (request.method === 'DELETE') return handleDelete(db, vaultId, authHash);
    return handlePut(request, db, vaultId, authHash, nowMs);
}

function isAllowedOrigin(request) {
    return request.headers.get('Origin') === ALLOWED_ORIGIN;
}

/** Adds the CORS grant for opaque-origin ("null") requests only. */
function withCors(request, response) {
    if (!isAllowedOrigin(request)) return response;
    const headers = new Headers(response.headers);
    headers.set('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
    headers.append('Vary', 'Origin');
    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
    });
}

/**
 * Answers a CORS preflight for the vault routes, or returns null when
 * the request is not a preflight. A preflight never carries the bearer
 * token and must not consume rate-limit budget or touch D1. Origins
 * other than the opaque "null" origin, and methods/headers outside the narrow
 * allow-list, get no CORS grant, so the browser blocks the real
 * request; non-browser clients are unaffected either way.
 */
function handlePreflight(request, url) {
    if (request.method !== 'OPTIONS') return null;
    if (!/^\/v1\/vaults\/[^/]+$/.test(url.pathname)) return null;
    const requestedMethod = request.headers.get(
        'Access-Control-Request-Method'
    );
    if (requestedMethod === null) return null;

    const requestedHeaders = (
        request.headers.get('Access-Control-Request-Headers') ?? ''
    )
        .split(',')
        .map((header) => header.trim().toLowerCase())
        .filter(Boolean);
    const allowed =
        isAllowedOrigin(request) &&
        CORS_ALLOW_METHODS.split(', ').includes(requestedMethod) &&
        requestedHeaders.every((header) =>
            CORS_ALLOWED_REQUEST_HEADERS.has(header)
        );
    if (!allowed) {
        return new Response(null, {
            status: 403,
            headers: {
                'Cache-Control': 'no-store',
                Vary: 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers',
            },
        });
    }
    return new Response(null, {
        status: 204,
        headers: {
            'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
            'Access-Control-Allow-Methods': CORS_ALLOW_METHODS,
            'Access-Control-Allow-Headers': CORS_ALLOW_HEADERS,
            'Access-Control-Max-Age': CORS_MAX_AGE_SECONDS,
            'Cache-Control': 'no-store',
            Vary: 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers',
        },
    });
}

export default {
    async fetch(request, env) {
        try {
            const preflight = handlePreflight(request, new URL(request.url));
            if (preflight) return preflight;
            return withCors(request, await handleRequest(request, env));
        } catch {
            // No error detail (and no request data) leaves the Worker.
            return withCors(
                request,
                jsonResponse(500, { error: 'internal' })
            );
        }
    },
};
