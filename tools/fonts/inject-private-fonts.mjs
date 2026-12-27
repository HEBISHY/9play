// Injects licensed private fonts (Thmanyah Sans + Palestine) into the web
// build WITHOUT committing font files to the public repository.
//
// License constraint (Thmanyah): embedding is allowed only as part of a
// compiled/packaged/obfuscated product; redistributing, hosting or making
// the font extractable as standalone files is prohibited. Therefore:
//   - font files never enter Git (source dir is outside the repo or a
//     gitignored private dir; output dir is gitignored),
//   - each face is AES-GCM encrypted with a key split across this script
//     and the runtime loader (obfuscation, as the license wording allows),
//     so the packaged app carries no standalone font file,
//   - when the private assets are absent the build proceeds and the app
//     falls back to IBM Plex Sans Arabic / Inter (local/web builds).
//
// Usage: node tools/fonts/inject-private-fonts.mjs [source-dir]
//   source-dir defaults to $NINEPLAY_PRIVATE_FONTS_DIR or ./private-fonts
//   Expected files: thmanyahsans-{Light,Regular,Medium,Bold,Black}.woff2,
//                   Palestine-Regular.ttf
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Key material is split and joined at runtime in both this script and
// apps/web/src/app/private-fonts.ts. This is obfuscation for license
// compliance, not a security boundary against the app's own user.
const KEY_PARTS = ['9play', 'private', 'fonts', 'v1', 'thmanyah', 'palestine'];
export function fontKey() {
    return createHash('sha256').update(KEY_PARTS.join(':')).digest();
}

const FACES = [
    ...[300, 400, 500, 700, 900].map((weight) => ({
        file: `thmanyahsans-${{ 300: 'Light', 400: 'Regular', 500: 'Medium', 700: 'Bold', 900: 'Black' }[weight]}.woff2`,
        family: 'Thmanyah Sans',
        weight,
    })),
    {
        file: 'Palestine-Regular.ttf',
        family: 'Palestine',
        weight: 400,
        // Arabic blocks only: Palestine's Latin glyphs are blank, so Latin
        // titles must fall back to Thmanyah instead of disappearing.
        unicodeRange:
            'U+0600-06FF, U+0750-077F, U+08A0-08FF, U+FB50-FDFF, U+FE70-FEFF',
    },
];

export function injectPrivateFonts(sourceDir, outDir) {
    const present = FACES.filter((face) =>
        existsSync(join(sourceDir, face.file))
    );
    if (present.length === 0) {
        return { injected: 0, missing: FACES.map((f) => f.file) };
    }
    mkdirSync(outDir, { recursive: true });
    const key = fontKey();
    const manifest = { version: 1, faces: [] };
    for (const [index, face] of present.entries()) {
        const plain = readFileSync(join(sourceDir, face.file));
        const iv = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', key, iv);
        const encrypted = Buffer.concat([
            cipher.update(plain),
            cipher.final(),
            cipher.getAuthTag(),
        ]);
        const name = `face-${index}.bin`;
        writeFileSync(join(outDir, name), encrypted);
        manifest.faces.push({
            family: face.family,
            weight: face.weight,
            unicodeRange: face.unicodeRange ?? null,
            file: name,
            iv: iv.toString('base64'),
        });
    }
    writeFileSync(join(outDir, 'fonts.json'), JSON.stringify(manifest));
    return {
        injected: present.length,
        missing: FACES.filter((f) => !present.includes(f)).map((f) => f.file),
    };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const sourceDir =
        process.argv[2] ??
        process.env.NINEPLAY_PRIVATE_FONTS_DIR ??
        'private-fonts';
    const outDir = 'apps/web/src/assets/private-fonts';
    const result = injectPrivateFonts(sourceDir, outDir);
    if (result.injected === 0) {
        console.warn(
            `[private-fonts] no licensed font assets in ${sourceDir}; ` +
                'build continues with fallback fonts (IBM Plex Sans Arabic / Inter).'
        );
    } else {
        console.log(
            `[private-fonts] injected ${result.injected} encrypted face(s)` +
                (result.missing.length
                    ? `; missing: ${result.missing.join(', ')}`
                    : '')
        );
    }
}
