/**
 * Loads the licensed private fonts (Thmanyah Sans for the whole UI,
 * Palestine for Arabic movie/series/episode titles) that the build
 * injected in encrypted form — see tools/fonts/inject-private-fonts.mjs.
 * The Thmanyah license allows embedding only inside a compiled/packaged/
 * obfuscated product and forbids hosting or extractable font files, so
 * the packaged app carries AES-GCM ciphertext, never a font file, and
 * the repository carries neither.
 *
 * Absent assets (local/web builds without the private source) resolve
 * quietly: the CSS stacks fall back to IBM Plex Sans Arabic / Inter.
 */
const KEY_PARTS = ['9play', 'private', 'fonts', 'v1', 'thmanyah', 'palestine'];

interface PrivateFontFace {
    family: string;
    weight: number;
    unicodeRange: string | null;
    file: string;
    iv: string;
}

async function fontKey(): Promise<CryptoKey> {
    const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(KEY_PARTS.join(':'))
    );
    return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, [
        'decrypt',
    ]);
}

export async function loadPrivateFonts(baseUri: string): Promise<void> {
    try {
        const manifestUrl = new URL(
            'assets/private-fonts/fonts.json',
            baseUri
        );
        const response = await fetch(manifestUrl);
        if (!response.ok) {
            return;
        }
        const manifest = (await response.json()) as {
            faces: PrivateFontFace[];
        };
        const key = await fontKey();
        await Promise.all(
            manifest.faces.map(async (face) => {
                const encrypted = await (
                    await fetch(new URL(face.file, manifestUrl))
                ).arrayBuffer();
                const plain = await crypto.subtle.decrypt(
                    {
                        name: 'AES-GCM',
                        iv: Uint8Array.from(atob(face.iv), (c) =>
                            c.charCodeAt(0)
                        ),
                    },
                    key,
                    encrypted
                );
                const fontFace = new FontFace(face.family, plain, {
                    weight: String(face.weight),
                    ...(face.unicodeRange
                        ? { unicodeRange: face.unicodeRange }
                        : {}),
                });
                await fontFace.load();
                document.fonts.add(fontFace);
            })
        );
    } catch {
        // Fallback stacks in CSS cover builds without private assets.
    }
}
