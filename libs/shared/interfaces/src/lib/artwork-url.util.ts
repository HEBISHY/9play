/**
 * Normalizes a provider artwork URL for direct `<img>` loading.
 *
 * Panels return poster fields in shapes a native image loader tolerates
 * but Chromium, rendering from `file://`, does not:
 *  - protocol-relative `//cdn.example.test/poster.jpg` resolves against
 *    the page scheme and becomes `file://cdn.example.test/...`;
 *  - schemeless `cdn.example.test/poster.jpg` is a relative path;
 *  - Windows-style backslashes and raw spaces / non-ASCII characters.
 *
 * Returns `undefined` for blank placeholders and non-image schemes so the
 * caller shows its placeholder instead of a broken image. Relative asset
 * paths (no host-like first segment) pass through unchanged.
 */
export function normalizeArtworkUrl(
    value: string | null | undefined
): string | undefined {
    if (typeof value !== 'string') return undefined;
    const raw = value.trim();
    if (!raw || /^(null|undefined|n\/a|-)$/i.test(raw)) return undefined;

    if (/^(data|blob|file|iptvnator-artwork):/i.test(raw)) return raw;

    let candidate = raw.replace(/\\/g, '/');
    if (candidate.startsWith('//')) {
        candidate = `https:${candidate}`;
    } else if (!/^[a-z][a-z0-9+.-]*:(\/\/|$)/i.test(candidate) && !/^[a-z][a-z0-9+.-]*:[^0-9]/i.test(candidate)) {
        // No scheme — or a `host:port` the scheme pattern would swallow.
        const firstSegment = candidate.split('/')[0] ?? '';
        // A path must follow the host: a bare `poster.jpg` is a relative
        // filename, not a host named "poster.jpg".
        const hostLike =
            candidate.includes('/') &&
            /^(\[[0-9a-f:]+\]|localhost|[a-z0-9-]+(\.[a-z0-9-]+)+)(:\d+)?$/i.test(
                firstSegment
            );
        if (!hostLike) return raw;
        candidate = `https://${candidate}`;
    }

    try {
        const url = new URL(candidate);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
            return undefined;
        }
        // `href` percent-encodes spaces and non-ASCII path characters the
        // panel left raw, which some CDNs reject unencoded.
        return url.href;
    } catch {
        return undefined;
    }
}
