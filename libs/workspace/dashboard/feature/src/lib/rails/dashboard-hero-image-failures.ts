import { DestroyRef, inject, signal } from '@angular/core';
import type { ArtworkImageService } from '@iptvnator/services';

/** How long a failed hero image stays benched before it is tried again. */
export const DASHBOARD_HERO_IMAGE_RETRY_MS = 30_000;

/**
 * Hero artwork URLs that just failed to load, benched for a cooldown.
 *
 * Bench, don't ban: one transient failure (provider hiccup at startup)
 * otherwise leaves the hero artwork-less for the whole session even though
 * the same poster loads fine in the rails below.
 */
export function createDashboardHeroImageFailures() {
    const failed = signal<Record<string, true>>({});
    const timers = new Map<string, ReturnType<typeof setTimeout>>();

    inject(DestroyRef).onDestroy(() => {
        for (const timer of timers.values()) clearTimeout(timer);
        timers.clear();
    });

    return {
        failed: failed.asReadonly(),
        /** The artwork arrived another way: lift the bench at once. */
        clear(url: string): void {
            const timer = timers.get(url);
            if (timer) {
                clearTimeout(timer);
                timers.delete(url);
            }
            if (!failed()[url]) return;
            failed.update((state) => {
                const next = { ...state };
                delete next[url];
                return next;
            });
        },
        markFailed(url: string): void {
            if (failed()[url]) return;
            failed.update((state) => ({ ...state, [url]: true }));
            timers.set(
                url,
                setTimeout(() => {
                    timers.delete(url);
                    failed.update((state) => {
                        if (!state[url]) return state;
                        const next = { ...state };
                        delete next[url];
                        return next;
                    });
                }, DASHBOARD_HERO_IMAGE_RETRY_MS)
            );
        },
    };
}

/**
 * The hero's second chance for artwork Chromium refused directly
 * (hotlink protection / wrong Content-Type): the main process fetches
 * the bytes and the data URL stands in, keyed by the normalized URL
 * that failed — the same rescue the catalog cards get. Without it a
 * refusing host left the hero on the blurred poster, or empty, while
 * the detail page showed the image.
 */
export function createDashboardHeroArtworkFallback(
    artworkImage: Pick<ArtworkImageService, 'fallbackDataUrl'>,
    imageFailures: ReturnType<typeof createDashboardHeroImageFailures>
) {
    const images = signal<Record<string, string>>({});
    const inFlight = new Set<string>();

    return {
        images: images.asReadonly(),
        /** Swap fetched data URLs into resolved artwork, in place of the URLs that failed. */
        apply<T extends { backdropUrl?: string; posterUrl?: string }>(
            artwork: T
        ): T {
            const fetched = images();
            const swap = (url: string | undefined) =>
                url ? (fetched[url] ?? url) : url;
            return {
                ...artwork,
                backdropUrl: swap(artwork.backdropUrl),
                posterUrl: swap(artwork.posterUrl),
            };
        },
        markFailed(url: string): void {
            // The fetched data URL itself failed: bench the original
            // URL it stood in for, drop the broken replacement.
            if (url.startsWith('data:')) {
                const original = Object.keys(images()).find(
                    (key) => images()[key] === url
                );
                if (original) {
                    images.update((state) => {
                        const next = { ...state };
                        delete next[original];
                        return next;
                    });
                    imageFailures.markFailed(original);
                }
                return;
            }
            // Bench first so the next candidate (poster, then the
            // gradient) shows at once; the fetch runs behind it and,
            // when it lands, lifts the bench and swaps the data in.
            imageFailures.markFailed(url);
            if (images()[url] || inFlight.has(url)) return;
            inFlight.add(url);
            void artworkImage.fallbackDataUrl(url).then((dataUrl) => {
                inFlight.delete(url);
                if (!dataUrl) return;
                images.update((state) => ({ ...state, [url]: dataUrl }));
                imageFailures.clear(url);
            });
        },
    };
}
