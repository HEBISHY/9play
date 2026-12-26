import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import worker, { MAX_PAYLOAD_BYTES } from '../src/index.js';
import { createFakeD1 } from './fake-d1.mjs';

// Synthetic identifiers shaped like the real ones (base64url 16/32 bytes).
const VAULT_ID = randomBytes(16).toString('base64url');
const OTHER_VAULT_ID = randomBytes(16).toString('base64url');
const TOKEN = randomBytes(32).toString('base64url');
const WRONG_TOKEN = randomBytes(32).toString('base64url');
// Synthetic opaque blob: nonce-sized prefix + filler, base64 like payload.ts.
const PAYLOAD = Buffer.concat([randomBytes(24), Buffer.from('synthetic-ciphertext')]).toString('base64');
const PAYLOAD_V2 = Buffer.concat([randomBytes(24), Buffer.from('synthetic-ciphertext-v2')]).toString('base64');

function makeEnv(overrides = {}) {
    return { DB: createFakeD1(), ...overrides };
}

function request(method, vaultId, { token = TOKEN, body, ip = '203.0.113.7', headers = {} } = {}) {
    return new Request(`https://sync.example.test/v1/vaults/${vaultId}`, {
        method,
        headers: {
            ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
            'CF-Connecting-IP': ip,
            ...headers,
        },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
}

const put = (env, vaultId, expectedVersion, payload, opts) =>
    worker.fetch(request('PUT', vaultId, { body: { expectedVersion, payload }, ...opts }), env);
const get = (env, vaultId, opts) => worker.fetch(request('GET', vaultId, opts), env);
const del = (env, vaultId, opts) => worker.fetch(request('DELETE', vaultId, opts), env);

test('create with expectedVersion 0, then GET returns version and payload', async () => {
    const env = makeEnv();
    const created = await put(env, VAULT_ID, 0, PAYLOAD);
    assert.equal(created.status, 200);
    assert.deepEqual(await created.json(), { version: 1 });

    const fetched = await get(env, VAULT_ID);
    assert.equal(fetched.status, 200);
    assert.deepEqual(await fetched.json(), { version: 1, payload: PAYLOAD });
});

test('stored row holds SHA-256 hex of the token, never the token itself', async () => {
    const env = makeEnv();
    await put(env, VAULT_ID, 0, PAYLOAD);
    const row = env.DB._db.prepare('SELECT * FROM vaults').get();
    assert.equal(row.vault_id, VAULT_ID);
    assert.equal(row.auth_hash, createHash('sha256').update(TOKEN).digest('hex'));
    assert.equal(row.payload, PAYLOAD);
    assert.equal(row.version, 1);
    assert.ok(Number.isSafeInteger(row.updated_at) && row.updated_at > 0);
    assert.ok(!JSON.stringify(row).includes(TOKEN));
});

test('CAS update with the current version succeeds and increments', async () => {
    const env = makeEnv();
    await put(env, VAULT_ID, 0, PAYLOAD);
    const updated = await put(env, VAULT_ID, 1, PAYLOAD_V2);
    assert.equal(updated.status, 200);
    assert.deepEqual(await updated.json(), { version: 2 });
    const fetched = await get(env, VAULT_ID);
    assert.deepEqual(await fetched.json(), { version: 2, payload: PAYLOAD_V2 });
});

test('stale CAS write is rejected 409 with currentVersion, payload untouched', async () => {
    const env = makeEnv();
    await put(env, VAULT_ID, 0, PAYLOAD);
    await put(env, VAULT_ID, 1, PAYLOAD_V2);
    const stale = await put(env, VAULT_ID, 1, PAYLOAD);
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).currentVersion, 2);
    const fetched = await get(env, VAULT_ID);
    assert.deepEqual(await fetched.json(), { version: 2, payload: PAYLOAD_V2 });
});

test('re-creating an existing vault (expectedVersion 0) is a 409', async () => {
    const env = makeEnv();
    await put(env, VAULT_ID, 0, PAYLOAD);
    const again = await put(env, VAULT_ID, 0, PAYLOAD_V2);
    assert.equal(again.status, 409);
    assert.equal((await again.json()).currentVersion, 1);
});

test('PUT expectedVersion > 0 on a missing vault is 409 currentVersion 0', async () => {
    const env = makeEnv();
    const res = await put(env, VAULT_ID, 3, PAYLOAD);
    assert.equal(res.status, 409);
    assert.equal((await res.json()).currentVersion, 0);
});

test('wrong token gets the identical 404 as a missing vault (GET/PUT/DELETE)', async () => {
    const env = makeEnv();
    await put(env, VAULT_ID, 0, PAYLOAD);

    const missing = await get(env, OTHER_VAULT_ID);
    const wrongGet = await get(env, VAULT_ID, { token: WRONG_TOKEN });
    assert.equal(missing.status, 404);
    assert.equal(wrongGet.status, 404);
    assert.equal(await wrongGet.text(), await missing.text());

    const wrongPut = await put(env, VAULT_ID, 1, PAYLOAD_V2, { token: WRONG_TOKEN });
    assert.equal(wrongPut.status, 404);

    const wrongDelete = await del(env, VAULT_ID, { token: WRONG_TOKEN });
    assert.equal(wrongDelete.status, 404);

    // Vault survived all three wrong-token attempts.
    const fetched = await get(env, VAULT_ID);
    assert.deepEqual(await fetched.json(), { version: 1, payload: PAYLOAD });
});

test('missing or malformed Authorization header is 401', async () => {
    const env = makeEnv();
    assert.equal((await get(env, VAULT_ID, { token: null })).status, 401);
    assert.equal(
        (await get(env, VAULT_ID, { token: null, headers: { Authorization: 'Basic abc' } })).status,
        401
    );
    assert.equal((await get(env, VAULT_ID, { token: 'short' })).status, 401);
});

test('DELETE removes the vault immediately; later GET is 404', async () => {
    const env = makeEnv();
    await put(env, VAULT_ID, 0, PAYLOAD);
    const deleted = await del(env, VAULT_ID);
    assert.equal(deleted.status, 204);
    assert.equal((await get(env, VAULT_ID)).status, 404);
    // Deleting again is also 404, and the id can be claimed afresh.
    assert.equal((await del(env, VAULT_ID)).status, 404);
    const recreated = await put(env, VAULT_ID, 0, PAYLOAD_V2);
    assert.equal(recreated.status, 200);
    assert.deepEqual(await recreated.json(), { version: 1 });
});

test('payload over 1 MiB decoded is 413; exactly 1 MiB is accepted', async () => {
    const env = makeEnv();
    const tooBig = Buffer.alloc(MAX_PAYLOAD_BYTES + 1, 7).toString('base64');
    assert.equal((await put(env, VAULT_ID, 0, tooBig)).status, 413);
    const exact = Buffer.alloc(MAX_PAYLOAD_BYTES, 7).toString('base64');
    const ok = await put(env, VAULT_ID, 0, exact);
    assert.equal(ok.status, 200);
});

test('malformed input is 400: bad JSON, bad version, non-base64, tiny payload, bad vaultId', async () => {
    const env = makeEnv();
    const badJson = await worker.fetch(request('PUT', VAULT_ID, { body: '{nope' }), env);
    assert.equal(badJson.status, 400);
    assert.equal((await put(env, VAULT_ID, -1, PAYLOAD)).status, 400);
    assert.equal((await put(env, VAULT_ID, 0.5, PAYLOAD)).status, 400);
    assert.equal((await put(env, VAULT_ID, 0, 'not base64!!')).status, 400);
    assert.equal((await put(env, VAULT_ID, 0, Buffer.from('tiny').toString('base64'))).status, 400);
    assert.equal((await get(env, 'bad.id.with.dots')).status, 400);
});

test('per-IP rate limit returns 429 with Retry-After', async () => {
    const env = makeEnv({ RATE_LIMIT_IP_PER_MIN: '3', RATE_LIMIT_VAULT_PER_MIN: '1000' });
    for (let i = 0; i < 3; i++) {
        assert.equal((await get(env, VAULT_ID)).status, 404);
    }
    const limited = await get(env, VAULT_ID);
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get('Retry-After'), '60');
    // A different IP is unaffected.
    assert.equal((await get(env, VAULT_ID, { ip: '203.0.113.8' })).status, 404);
});

test('per-vault rate limit returns 429 across different IPs', async () => {
    const env = makeEnv({ RATE_LIMIT_IP_PER_MIN: '1000', RATE_LIMIT_VAULT_PER_MIN: '2' });
    assert.equal((await get(env, VAULT_ID, { ip: '203.0.113.1' })).status, 404);
    assert.equal((await get(env, VAULT_ID, { ip: '203.0.113.2' })).status, 404);
    assert.equal((await get(env, VAULT_ID, { ip: '203.0.113.3' })).status, 429);
    // A different vault is unaffected.
    assert.equal((await get(env, OTHER_VAULT_ID, { ip: '203.0.113.3' })).status, 404);
});

test('unknown route 404, wrong method 405, healthz 200', async () => {
    const env = makeEnv();
    const unknown = await worker.fetch(new Request('https://sync.example.test/nope'), env);
    assert.equal(unknown.status, 404);
    const wrongMethod = await worker.fetch(
        request('POST', VAULT_ID, { body: {} }),
        env
    );
    assert.equal(wrongMethod.status, 405);
    const health = await worker.fetch(new Request('https://sync.example.test/healthz'), env);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ok: true });
});

test('responses carry Cache-Control: no-store', async () => {
    const env = makeEnv();
    await put(env, VAULT_ID, 0, PAYLOAD);
    const fetched = await get(env, VAULT_ID);
    assert.equal(fetched.headers.get('Cache-Control'), 'no-store');
});
