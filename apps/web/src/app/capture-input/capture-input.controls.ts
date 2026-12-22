import { signal } from '@angular/core';

export interface CaptureKeyActions {
    togglePictureInPicture(): void;
    screenshot(): void;
    toggleRecording(): void;
    running(): boolean;
    pokeControls(): void;
}

/**
 * Overlay bars + transient notice. The bottom bar shows only when the
 * mouse moves into the bottom strip of the stage (the shared player
 * controls apply the same rule to themselves); the top bar also answers
 * movement near the top. Both hide after 2.5s of stillness while running
 * (the same delay as the shared player controls) — inside and outside
 * fullscreen alike. They stay while the mouse rests on a bar, the
 * settings drawer is open, or keyboard focus is inside the stage.
 */
export class CaptureOverlay {
    readonly controlsVisible = signal(true);
    readonly noticeKey = signal<string | null>(null);
    private hideTimer: ReturnType<typeof setTimeout> | null = null;
    /** Mouse resting on the top or bottom bar: bars stay until it leaves. */
    private hovered = false;
    private noticeTimer: ReturnType<typeof setTimeout> | null = null;

    constructor(
        private readonly stage: () => HTMLElement,
        private readonly running: () => boolean,
        private readonly settingsOpen: () => boolean
    ) {}

    poke(): void {
        this.controlsVisible.set(true);
        this.scheduleHide(2500);
    }

    /** Cursor left the picture: hide sooner, unless busy in settings. */
    leave(): void {
        this.scheduleHide(800);
    }

    show(): void {
        this.controlsVisible.set(true);
    }

    /** Mouse entered/left a bar: hover pins the bars, leaving re-arms hide. */
    setHovered(hovered: boolean): void {
        if (this.hovered === hovered) return;
        this.hovered = hovered;
        if (hovered) {
            if (this.hideTimer) clearTimeout(this.hideTimer);
            this.hideTimer = null;
            this.controlsVisible.set(true);
        } else {
            this.scheduleHide(2500);
        }
    }

    showNotice(key: string): void {
        this.noticeKey.set(key);
        if (this.noticeTimer) clearTimeout(this.noticeTimer);
        this.noticeTimer = setTimeout(() => this.noticeKey.set(null), 3500);
    }

    destroy(): void {
        if (this.hideTimer) clearTimeout(this.hideTimer);
        if (this.noticeTimer) clearTimeout(this.noticeTimer);
    }

    private scheduleHide(delay: number): void {
        if (this.hideTimer) clearTimeout(this.hideTimer);
        if (!this.running()) return;
        this.hideTimer = setTimeout(() => {
            this.hideTimer = null;
            const active = document.activeElement;
            // Only keyboard focus pins the bars. A button clicked with the
            // mouse keeps DOM focus forever, and counting that as "busy"
            // left the bottom bar covering the picture until the next
            // click; mouse-clicked controls do not match :focus-visible.
            const keyboardFocusInside =
                active instanceof HTMLElement &&
                active !== this.stage() &&
                this.stage().contains(active) &&
                active.matches(':focus-visible');
            if (!this.hovered && !this.settingsOpen() && !keyboardFocusInside) {
                this.controlsVisible.set(false);
                return;
            }
            // Busy right now (bar hover / settings drawer / keyboard): keep checking
            // instead of giving up, so the bars still hide once the user
            // is done and the mouse is still. Any movement pokes and
            // replaces this timer.
            this.scheduleHide(1000);
        }, delay);
    }
}

/** Player keyboard shortcuts; ignored while typing in a field. */
export function handleCaptureKey(
    event: KeyboardEvent,
    actions: CaptureKeyActions
): void {
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        target?.closest('input, select, textarea, [contenteditable]')
    )
        return;
    const key = event.key.toLowerCase();
    if (key === 'p') actions.togglePictureInPicture();
    else if (key === 's') actions.screenshot();
    else if (key === 'r' && actions.running()) actions.toggleRecording();
    else return;
    actions.pokeControls();
}
