import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createDecipheriv } from 'node:crypto';
import { fontKey, injectPrivateFonts } from './inject-private-fonts.mjs';

test('absent private assets inject nothing and report missing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fonts-'));
    const result = injectPrivateFonts(dir, join(dir, 'out'));
    assert.equal(result.injected, 0);
    assert.equal(result.missing.length, 6);
});

test('injected faces are encrypted, decryptable, and carry no font bytes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fonts-'));
    const plain = Buffer.from('wOF2-fake-font-bytes-for-test');
    writeFileSync(join(dir, 'thmanyahsans-Regular.woff2'), plain);
    writeFileSync(join(dir, 'Palestine-Regular.ttf'), plain);
    const out = join(dir, 'out');
    const result = injectPrivateFonts(dir, out);
    assert.equal(result.injected, 2);
    const manifest = JSON.parse(readFileSync(join(out, 'fonts.json'), 'utf8'));
    assert.equal(manifest.faces[1].family, 'Palestine');
    assert.match(manifest.faces[1].unicodeRange, /0600-06FF/);
    const encrypted = readFileSync(join(out, manifest.faces[0].file));
    assert.equal(encrypted.includes(plain), false);
    const iv = Buffer.from(manifest.faces[0].iv, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', fontKey(), iv);
    decipher.setAuthTag(encrypted.subarray(encrypted.length - 16));
    const decrypted = Buffer.concat([
        decipher.update(encrypted.subarray(0, encrypted.length - 16)),
        decipher.final(),
    ]);
    assert.deepEqual(decrypted, plain);
});
