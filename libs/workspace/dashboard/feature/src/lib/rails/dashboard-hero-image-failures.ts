import { DestroyRef, inject, signal } from '@angular/core';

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
