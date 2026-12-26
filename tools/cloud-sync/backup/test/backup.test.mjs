import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
    existsSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    utimesSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    decryptBackup,
    encryptExport,
    inspectExport,
    pruneBackups,
    readKeyFile,
} from '../backup.mjs';

const BACKUP_CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'backup.mjs');
const KEY = new Uint8Array(randomBytes(32));
const WRONG_KEY = new Uint8Array(randomBytes(32));

/** Synthetic D1 export: schema + 3 vaults + a rate-limit row. */
function syntheticExport(vaultCount = 3) {
    const lines = [
        'PRAGMA defer_foreign_keys=TRUE;',
        'CREATE TABLE vaults (vault_id TEXT PRIMARY KEY, auth_hash TEXT NOT NULL, payload TEXT NOT NULL, version INTEGER NOT NULL, updated_at INTEGER NOT NULL);',
        'CREATE TABLE rate_limits (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL);',
    ];
    for (let i = 0; i < vaultCount; i++) {
        const vaultId = randomBytes(16).toString('base64url');
        const authHash = createHash('sha256').update(`synthetic-token-${i}`).digest('hex');
        const payload = Buffer.concat([randomBytes(24), Buffer.from(`synthetic-${i}`)]).toString('base64');
        lines.push(
            `INSERT INTO vaults VALUES('${vaultId}','${authHash}','${payload}',${i + 1},${1700000000000 + i});`
        );
    }
    lines.push("INSERT INTO rate_limits VALUES('ip:203.0.113.7',1700000000000,5);");
    return Buffer.from(lines.join('\n') + '\n', 'utf8');
}

function tempDir(t) {
    const dir = mkdtempSync(join(tmpdir(), '9play-sync-backup-test-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

test('full cycle: export -> encrypt -> decrypt -> identical bytes, manifest verified', () => {
    const exportBytes = syntheticExport(3);
    const { fileBytes, manifest } = encryptExport(exportBytes, KEY);
    assert.equal(manifest.vaultCount, 3);
    assert.equal(manifest.sha256, createHash('sha256').update(exportBytes).digest('hex'));
    assert.equal(manifest.byteLength, exportBytes.length);

    const restored = decryptBackup(fileBytes, KEY);
    assert.deepEqual(restored.exportBytes, exportBytes);
    assert.deepEqual(restored.manifest, manifest);
    assert.equal(inspectExport(restored.exportBytes).vaultCount, 3);
});

test('ciphertext does not contain export plaintext markers', () => {
    const exportBytes = syntheticExport(2);
    const { fileBytes } = encryptExport(exportBytes, KEY);
    assert.ok(!fileBytes.includes(Buffer.from('INSERT INTO vaults')));
    assert.ok(!fileBytes.includes(Buffer.from('auth_hash')));
});

test('flipping one ciphertext byte makes decryption fail', () => {
    const { fileBytes } = encryptExport(syntheticExport(1), KEY);
    const tampered = Buffer.from(fileBytes);
    tampered[tampered.length - 1] ^= 0x01;
    assert.throws(() => decryptBackup(tampered, KEY));
});

test('tampering with the header date fails (AAD binding)', () => {
    const { fileBytes } = encryptExport(
        syntheticExport(1),
        KEY,
        '2026-12-26T00:00:00.000Z'
    );
    const tampered = Buffer.from(
        fileBytes.toString('latin1').replace('2026-12-26', '2026-12-27'),
        'latin1'
    );
    assert.throws(() => decryptBackup(tampered, KEY));
});

test('wrong key fails decryption', () => {
    const { fileBytes } = encryptExport(syntheticExport(1), KEY);
    assert.throws(() => decryptBackup(fileBytes, WRONG_KEY));
});

test('encrypt refuses an export that does not import or lacks vaults', () => {
    assert.throws(() => encryptExport(Buffer.from('not sql at all;;;'), KEY));
    assert.throws(() =>
        encryptExport(Buffer.from('CREATE TABLE other (x INTEGER);'), KEY)
    );
});

test('key file accepts raw 32 bytes, hex, and base64; rejects other sizes', (t) => {
    const dir = tempDir(t);
    const rawPath = join(dir, 'raw.key');
    writeFileSync(rawPath, KEY);
    assert.deepEqual(readKeyFile(rawPath), KEY);

    const hexPath = join(dir, 'hex.key');
    writeFileSync(hexPath, Buffer.from(KEY).toString('hex') + '\n');
    assert.deepEqual(readKeyFile(hexPath), KEY);

    const b64Path = join(dir, 'b64.key');
    writeFileSync(b64Path, Buffer.from(KEY).toString('base64') + '\n');
    assert.deepEqual(readKeyFile(b64Path), KEY);

    const shortPath = join(dir, 'short.key');
    writeFileSync(shortPath, randomBytes(16));
    assert.throws(() => readKeyFile(shortPath), /32 raw bytes/);
});

test('pruneBackups keeps newest 4 and removes the rest, ignoring other files', (t) => {
    const dir = tempDir(t);
    for (let i = 0; i < 6; i++) {
        const path = join(dir, `9play-sync-backup-2026122${i}T000000Z.9pbk`);
        writeFileSync(path, 'x');
        const when = new Date(Date.UTC(2026, 11, 20 + i));
        utimesSync(path, when, when);
    }
    writeFileSync(join(dir, 'unrelated.txt'), 'keep me');
    const removed = pruneBackups(dir, 4);
    assert.equal(removed.length, 2);
    const remaining = readdirSync(dir).sort();
    assert.deepEqual(remaining, [
        '9play-sync-backup-20261222T000000Z.9pbk',
        '9play-sync-backup-20261223T000000Z.9pbk',
        '9play-sync-backup-20261224T000000Z.9pbk',
        '9play-sync-backup-20261225T000000Z.9pbk',
        'unrelated.txt',
    ]);
});

test('CLI cycle: encrypt --delete-raw, verify, decrypt restores identical export', (t) => {
    const dir = tempDir(t);
    const keyPath = join(dir, 'backup.key');
    writeFileSync(keyPath, KEY, { mode: 0o600 });
    const exportPath = join(dir, 'export.sql');
    const exportBytes = syntheticExport(4);
    writeFileSync(exportPath, exportBytes);
    const outDir = join(dir, 'backups');

    const encryptOut = execFileSync(
        process.execPath,
        [BACKUP_CLI, 'encrypt', '--in', exportPath, '--key-file', keyPath,
         '--out-dir', outDir, '--delete-raw'],
        { encoding: 'utf8' }
    );
    const summary = JSON.parse(encryptOut);
    assert.equal(summary.vaultCount, 4);
    assert.equal(summary.verified, true);
    assert.equal(summary.rawDeleted, true);
    assert.ok(!existsSync(exportPath), 'raw export deleted after verified encrypt');

    const backupPath = join(outDir, summary.backup);
    const verifyOut = execFileSync(
        process.execPath,
        [BACKUP_CLI, 'verify', '--in', backupPath, '--key-file', keyPath],
        { encoding: 'utf8' }
    );
    assert.equal(JSON.parse(verifyOut).verified, true);

    const restoredPath = join(dir, 'restored.sql');
    execFileSync(
        process.execPath,
        [BACKUP_CLI, 'decrypt', '--in', backupPath, '--key-file', keyPath,
         '--out', restoredPath],
        { encoding: 'utf8' }
    );
    assert.deepEqual(readFileSync(restoredPath), exportBytes);
});

test('CLI encrypt without --delete-raw keeps the raw export', (t) => {
    const dir = tempDir(t);
    const keyPath = join(dir, 'backup.key');
    writeFileSync(keyPath, KEY, { mode: 0o600 });
    const exportPath = join(dir, 'export.sql');
    writeFileSync(exportPath, syntheticExport(1));
    execFileSync(
        process.execPath,
        [BACKUP_CLI, 'encrypt', '--in', exportPath, '--key-file', keyPath,
         '--out-dir', join(dir, 'backups')],
        { encoding: 'utf8' }
    );
    assert.ok(existsSync(exportPath));
});

test('CLI encrypt failure (bad key file) leaves raw export untouched, writes no backup', (t) => {
    const dir = tempDir(t);
    const keyPath = join(dir, 'bad.key');
    writeFileSync(keyPath, randomBytes(10));
    const exportPath = join(dir, 'export.sql');
    writeFileSync(exportPath, syntheticExport(1));
    const outDir = join(dir, 'backups');
    assert.throws(() =>
        execFileSync(
            process.execPath,
            [BACKUP_CLI, 'encrypt', '--in', exportPath, '--key-file', keyPath,
             '--out-dir', outDir, '--delete-raw'],
            { encoding: 'utf8', stdio: 'pipe' }
        )
    );
    assert.ok(existsSync(exportPath));
    assert.ok(!existsSync(outDir) || readdirSync(outDir).length === 0);
});
