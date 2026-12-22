import { signal } from '@angular/core';

/**
 * Floating mini-window picture-in-picture, backed by the Electron main
 * process (the app window shrinks to a small always-on-top player).
 *
 * This is the PiP path for embedded MPV — it renders into a native child
 * window, so there is no <video> element for requestPictureInPicture — and
 * the fallback for web players when native video PiP is refused (seen on
 * Windows, where the request rejects and the button appeared dead).
 *
 * State is module-level because the window is: whichever player toggled it,
 * every player's button must agree on whether it is active.
 */

const active = signal(false);
let pending = false;

export const pictureInPictureWindowActive = active.asReadonly();

function bridge(): (() => Promise<{ active: boolean }>) | null {
    if (typeof window === 'undefined') {
        return null;
    }
    const toggle = window.electron?.togglePictureInPictureWindow;
    return typeof toggle === 'function' ? toggle : null;
}

export function pictureInPictureWindowAvailable(): boolean {
    return bridge() !== null;
}

/** Toggle the mini-window; resolves to whether it is now active. */
export async function togglePictureInPictureWindow(): Promise<boolean> {
    const toggle = bridge();
    if (!toggle || pending) {
        return active();
    }
    pending = true;
    try {
        const result = await toggle();
        active.set(result?.active === true);
    } catch {
        // Bridge refused: keep the last known state rather than guessing.
    } finally {
        pending = false;
    }
    return active();
}
