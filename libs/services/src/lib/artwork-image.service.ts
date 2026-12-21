import { Injectable } from '@angular/core';
import { normalizeArtworkUrl } from '@iptvnator/shared/interfaces';

/**
 * Second chance for artwork Chromium refused to load directly.
 *
 * Provider posters fail as plain `<img>` for reasons native players never
 * hit: hotlink protection keyed on the Electron User-Agent or the empty
 * Referer of a `file://` page, or a wrong Content-Type that Chromium's
 * opaque-response blocker rejects even though the bytes are a fine WebP.
 * In Electron the main process re-fetches the bytes itself and returns a
 * data URL; elsewhere (PWA) there is no bridge and this resolves null.
 *
 * Results — including failures — are cached per URL for the session so a
 * rail full of cards from one refusing host asks once, not per card.
 */
@Injectable({ providedIn: 'root' })
export class ArtworkImageService {
    private readonly cache = new Map<string, Promise<string | null>>();

    /** Normalized URL safe for a direct `<img src>`, or undefined. */
    directUrl(value: string | null | undefined): string | undefined {
        return normalizeArtworkUrl(value);
    }

    /** Data URL fetched by the main process, or null when unavailable. */
    fallbackDataUrl(value: string | null | undefined): Promise<string | null> {
        const url = normalizeArtworkUrl(value);
        if (!url || !/^https?:/i.test(url)) return Promise.resolve(null);
        const fetchArtworkImage = window.electron?.fetchArtworkImage;
        if (typeof fetchArtworkImage !== 'function') {
            return Promise.resolve(null);
        }
        let pending = this.cache.get(url);
        if (!pending) {
            pending = fetchArtworkImage(url).catch(() => null);
            this.cache.set(url, pending);
        }
        return pending;
    }
}
