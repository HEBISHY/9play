#!/usr/bin/env node
/**
 * Encrypted backup for the 9PLAY cloud-sync D1 database.
 *
 * A `wrangler d1 export` file contains every vault's auth-hash and
 * ciphertext. It is far less sensitive than plaintext user data, but it
 * still enables offline password guessing against the trial construction,
 * so it is encrypted at rest here with XChaCha20-Poly1305 under a 32-byte
 * key that lives in a local key file chosen by the operator. This tool
 * never generates a key, never prints key material, and refuses to write
 * a backup it cannot immediately decrypt and verify.
 *
 * File format v1:
 *   magic "9PBK" | version u8=1 | headerLen u32be | header JSON | ciphertext
 *   header JSON = {format, version, createdAt, nonce(base64, 24 bytes)}
 *   AAD = utf8("9play-sync/v1/backup\n" + createdAt)
 *   plaintext = manifestLen u32be | manifest JSON | raw D1 export bytes
 *   manifest = {createdAt, vaultCount, sha256, byteLength}
 * The manifest is inside the ciphertext; only the date and nonce are in
 * the clear header.
 *
 * Verification is triple: Poly1305 tag (decrypt), manifest SHA-256 +
 * vault count against the decrypted export, and a trial import of the
 * export into in-memory SQLite with a live COUNT(*) on the vaults table.
 *
 * Usage:
 *   node backup.mjs encrypt --in export.sql --key-file ~/keys/sync.key \
 *       --out-dir ~/backups/9play-sync [--keep 4] [--delete-raw]
 *   node backup.mjs verify  --in backup.9pbk --key-file ~/keys/sync.key
 *   node backup.mjs decrypt --in backup.9pbk --key-file ~/keys/sync.key \
 *       --out export.sql [--force]
 *
 * Generate the key OUTSIDE any repository, e.g.:
 *   openssl rand 32 > ~/9play-sync-backup.key && chmod 600 ~/9play-sync-backup.key
 * Key file may hold 32 raw bytes, 64 hex chars, or base64 of 32 bytes.
 */
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
    existsSync,
    mkdirSync,
    readFileSync,
    readdirSync,
    statSync,
    unlinkSync,
    writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';

export const BACKUP_FORMAT_VERSION = 1;
export const DEFAULT_KEEP = 4;
const MAGIC = Buffer.from('9PBK', 'ascii');
const BACKUP_NAME_PATTERN = /^9play-sync-backup-.*\.9pbk$/;

const sha256Hex = (bytes) => createHash('sha256').update(bytes).digest('hex');
const aadFor = (createdAt) =>
    new TextEncoder().encode(`9play-sync/v1/backup\n${createdAt}`);

/** Read a 32-byte key from a file: raw bytes, hex, or base64. Never logged. */
export function readKeyFile(keyPath) {
    const raw = readFileSync(keyPath);
    if (raw.length === 32) return new Uint8Array(raw);
    const text = raw.toString('utf8').trim();
    if (/^[0-9a-fA-F]{64}$/.test(text)) {
        return new Uint8Array(Buffer.from(text, 'hex'));
    }
    const decoded = Buffer.from(text, 'base64');
    if (decoded.length === 32 && decoded.toString('base64') === text) {
        return new Uint8Array(decoded);
    }
    throw new Error(
        'key file must contain exactly 32 raw bytes, 64 hex chars, or base64 of 32 bytes'
    );
}

/**
 * Trial-import a D1 SQL export into in-memory SQLite and count vaults.
 * Throws if the export does not import cleanly or has no vaults table.
 */
export function inspectExport(exportBytes) {
    const sql = new TextDecoder('utf-8', { fatal: true }).decode(exportBytes);
    const db = new DatabaseSync(':memory:');
    try {
        db.exec(sql);
        const table = db
            .prepare(
                "SELECT name FROM sqlite_master WHERE type='table' AND name='vaults'"
            )
            .get();
        if (!table) throw new Error('export has no vaults table');
        const row = db.prepare('SELECT COUNT(*) AS n FROM vaults').get();
        return { vaultCount: Number(row.n) };
    } finally {
        db.close();
    }
}

export function encryptExport(exportBytes, key, createdAt = new Date().toISOString()) {
    if (key.length !== 32) throw new Error('key must be 32 bytes');
    // Refuse to back up an export we cannot prove restorable.
    const { vaultCount } = inspectExport(exportBytes);
    const manifest = {
        createdAt,
        vaultCount,
        sha256: sha256Hex(exportBytes),
        byteLength: exportBytes.length,
    };
    const manifestBytes = Buffer.from(JSON.stringify(manifest), 'utf8');
    const lengthPrefix = Buffer.alloc(4);
    lengthPrefix.writeUInt32BE(manifestBytes.length);
    const plaintext = Buffer.concat([lengthPrefix, manifestBytes, exportBytes]);

    const nonce = randomBytes(24);
    const header = {
        format: '9play-sync-backup',
        version: BACKUP_FORMAT_VERSION,
        createdAt,
        nonce: nonce.toString('base64'),
    };
    const headerBytes = Buffer.from(JSON.stringify(header), 'utf8');
    const headerPrefix = Buffer.alloc(MAGIC.length + 1 + 4);
    MAGIC.copy(headerPrefix, 0);
    headerPrefix[MAGIC.length] = BACKUP_FORMAT_VERSION;
    headerPrefix.writeUInt32BE(headerBytes.length, MAGIC.length + 1);

    const ciphertext = xchacha20poly1305(key, nonce, aadFor(createdAt)).encrypt(
        plaintext
    );
    return {
        fileBytes: Buffer.concat([headerPrefix, headerBytes, ciphertext]),
        manifest,
    };
}

/**
 * Decrypt and fully verify a backup file. Throws on any failure:
 * bad magic/version/header, Poly1305 tag mismatch (wrong key or tamper),
 * manifest hash/count mismatch, or a failed SQLite trial import.
 */
export function decryptBackup(fileBytes, key) {
    if (key.length !== 32) throw new Error('key must be 32 bytes');
    const prefixLength = MAGIC.length + 1 + 4;
    if (fileBytes.length < prefixLength + 16) {
        throw new Error('backup file too short');
    }
    if (!fileBytes.subarray(0, MAGIC.length).equals(MAGIC)) {
        throw new Error('not a 9play-sync backup file (bad magic)');
    }
    if (fileBytes[MAGIC.length] !== BACKUP_FORMAT_VERSION) {
        throw new Error(`unsupported backup version ${fileBytes[MAGIC.length]}`);
    }
    const headerLength = fileBytes.readUInt32BE(MAGIC.length + 1);
    const headerEnd = prefixLength + headerLength;
    if (headerLength === 0 || headerEnd >= fileBytes.length) {
        throw new Error('corrupt backup header length');
    }
    let header;
    try {
        header = JSON.parse(fileBytes.subarray(prefixLength, headerEnd).toString('utf8'));
    } catch {
        throw new Error('corrupt backup header');
    }
    if (
        header.format !== '9play-sync-backup' ||
        header.version !== BACKUP_FORMAT_VERSION ||
        typeof header.createdAt !== 'string' ||
        typeof header.nonce !== 'string'
    ) {
        throw new Error('corrupt backup header fields');
    }
    const nonce = Buffer.from(header.nonce, 'base64');
    if (nonce.length !== 24) throw new Error('corrupt backup nonce');

    // Poly1305 tag check happens inside decrypt; any tampered byte or a
    // wrong key throws here.
    const plaintext = Buffer.from(
        xchacha20poly1305(key, nonce, aadFor(header.createdAt)).decrypt(
            fileBytes.subarray(headerEnd)
        )
    );
    if (plaintext.length < 4) throw new Error('corrupt backup plaintext');
    const manifestLength = plaintext.readUInt32BE(0);
    if (4 + manifestLength > plaintext.length) {
        throw new Error('corrupt backup manifest length');
    }
    let manifest;
    try {
        manifest = JSON.parse(plaintext.subarray(4, 4 + manifestLength).toString('utf8'));
    } catch {
        throw new Error('corrupt backup manifest');
    }
    const exportBytes = plaintext.subarray(4 + manifestLength);

    if (manifest.createdAt !== header.createdAt) {
        throw new Error('manifest/header date mismatch');
    }
    if (manifest.byteLength !== exportBytes.length) {
        throw new Error('manifest byte length mismatch');
    }
    if (manifest.sha256 !== sha256Hex(exportBytes)) {
        throw new Error('manifest SHA-256 mismatch');
    }
    const { vaultCount } = inspectExport(exportBytes);
    if (manifest.vaultCount !== vaultCount) {
        throw new Error(
            `manifest vault count ${manifest.vaultCount} != imported count ${vaultCount}`
        );
    }
    return { manifest, exportBytes: Buffer.from(exportBytes) };
}

/** Keep the newest `keep` backups in a directory; delete older ones. */
export function pruneBackups(outDir, keep = DEFAULT_KEEP) {
    if (!Number.isSafeInteger(keep) || keep < 1) {
        throw new Error('--keep must be a positive integer');
    }
    const backups = readdirSync(outDir)
        .filter((name) => BACKUP_NAME_PATTERN.test(name))
        .map((name) => ({ name, mtimeMs: statSync(join(outDir, name)).mtimeMs }))
        .sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));
    const removed = [];
    for (const stale of backups.slice(keep)) {
        unlinkSync(join(outDir, stale.name));
        removed.push(stale.name);
    }
    return removed;
}

function backupFileName(createdAt) {
    const stamp = createdAt.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    return `9play-sync-backup-${stamp}.9pbk`;
}

function parseArgs(argv) {
    const [command, ...rest] = argv;
    const options = {};
    for (let i = 0; i < rest.length; i++) {
        const arg = rest[i];
        if (arg === '--delete-raw') options.deleteRaw = true;
        else if (arg === '--force') options.force = true;
        else if (arg.startsWith('--')) {
            const value = rest[++i];
            if (value === undefined) throw new Error(`missing value for ${arg}`);
            options[arg.slice(2)] = value;
        } else {
            throw new Error(`unexpected argument: ${arg}`);
        }
    }
    return { command, options };
}

function requireOption(options, name) {
    if (!options[name]) throw new Error(`--${name} is required`);
    return options[name];
}

function warnIfKeyInsideRepo(keyPath) {
    const toolsDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    if (resolve(keyPath).startsWith(toolsDir)) {
        console.error(
            'WARNING: key file is inside the repository tree; move it outside and rotate it.'
        );
    }
}

function commandEncrypt(options) {
    const inPath = requireOption(options, 'in');
    const keyPath = requireOption(options, 'key-file');
    const outDir = requireOption(options, 'out-dir');
    const keep = options.keep === undefined ? DEFAULT_KEEP : Number(options.keep);
    warnIfKeyInsideRepo(keyPath);
    if (resolve(keyPath) === resolve(inPath)) {
        throw new Error('key file must not be the export file');
    }
    const key = readKeyFile(keyPath);
    const exportBytes = readFileSync(inPath);
    const { fileBytes, manifest } = encryptExport(exportBytes, key);

    mkdirSync(outDir, { recursive: true });
    let outPath = join(outDir, backupFileName(manifest.createdAt));
    for (let suffix = 2; existsSync(outPath); suffix++) {
        outPath = join(
            outDir,
            backupFileName(manifest.createdAt).replace(/\.9pbk$/, `-${suffix}.9pbk`)
        );
    }
    writeFileSync(outPath, fileBytes, { mode: 0o600 });

    // Read back and run the full triple verification before anything is
    // pruned or deleted; a backup that does not verify is removed.
    try {
        decryptBackup(readFileSync(outPath), key);
    } catch (error) {
        unlinkSync(outPath);
        throw new Error(`written backup failed verification, removed: ${error.message}`);
    }

    const removed = pruneBackups(outDir, keep);
    let rawDeleted = false;
    if (options.deleteRaw) {
        unlinkSync(inPath);
        rawDeleted = true;
    }
    console.log(
        JSON.stringify(
            {
                backup: basename(outPath),
                createdAt: manifest.createdAt,
                vaultCount: manifest.vaultCount,
                exportSha256: manifest.sha256,
                verified: true,
                pruned: removed,
                rawDeleted,
            },
            null,
            2
        )
    );
}

function commandVerify(options) {
    const inPath = requireOption(options, 'in');
    const keyPath = requireOption(options, 'key-file');
    warnIfKeyInsideRepo(keyPath);
    const { manifest } = decryptBackup(readFileSync(inPath), readKeyFile(keyPath));
    console.log(
        JSON.stringify({ backup: basename(inPath), verified: true, ...manifest }, null, 2)
    );
}

function commandDecrypt(options) {
    const inPath = requireOption(options, 'in');
    const keyPath = requireOption(options, 'key-file');
    const outPath = requireOption(options, 'out');
    warnIfKeyInsideRepo(keyPath);
    if (existsSync(outPath) && !options.force) {
        throw new Error(`output already exists (use --force to overwrite): ${outPath}`);
    }
    // Full verification runs before any plaintext touches disk.
    const { manifest, exportBytes } = decryptBackup(
        readFileSync(inPath),
        readKeyFile(keyPath)
    );
    writeFileSync(outPath, exportBytes, { mode: 0o600 });
    console.log(
        JSON.stringify(
            {
                restored: basename(outPath),
                createdAt: manifest.createdAt,
                vaultCount: manifest.vaultCount,
                exportSha256: manifest.sha256,
                verified: true,
            },
            null,
            2
        )
    );
}

export function main(argv) {
    const { command, options } = parseArgs(argv);
    if (command === 'encrypt') return commandEncrypt(options);
    if (command === 'verify') return commandVerify(options);
    if (command === 'decrypt') return commandDecrypt(options);
    throw new Error('usage: backup.mjs <encrypt|verify|decrypt> [options] (see file header)');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        main(process.argv.slice(2));
    } catch (error) {
        console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
    }
}
