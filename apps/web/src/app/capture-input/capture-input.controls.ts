import { signal } from '@angular/core';

export interface CaptureKeyActions {
    toggleFullscreen(): void;
    togglePictureInPicture(): void;
    toggleMute(): void;
    screenshot(): void;
    toggleRecording(): void;
    toggleControls(): void;
    stepVolume(delta: number): void;
    toggleStartStop(): void;
    running(): boolean;
    controlsVisible(): boolean;
    pokeControls(): void;
}

/**
 * Overlay bars + transient notice. Both bars show on any mouse
 * movement and hide after 3s of stillness while running — inside
 * and outside fullscreen alike. They stay while the settings
 * drawer is open or keyboard focus is inside the stage.
 */
export class CaptureOverlay {
    readonly controlsVisible = signal(true);
    readonly noticeKey = signal<string | null>(null);
    private hideTimer: ReturnType<typeof setTimeout> | null = null;
    private noticeTimer: ReturnType<typeof setTimeout> | null = null;

    constructor(
        private readonly stage: () => HTMLElement,
        private readonly running: () => boolean,
        private readonly settingsOpen: () => boolean
    ) {}

    poke(): void {
        this.controlsVisible.set(true);
        this.scheduleHide(3000);
    }

    /** Cursor left the picture: hide sooner, unless busy in settings. */
    leave(): void {
        this.scheduleHide(800);
    }

    show(): void {
        this.controlsVisible.set(true);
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
            const active = document.activeElement;
            const focusInside =
                active instanceof HTMLElement &&
                active !== this.stage() &&
                this.stage().contains(active);
            if (!this.settingsOpen() && !focusInside)
                this.controlsVisible.set(false);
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
    if (key === 'f') actions.toggleFullscreen();
    else if (key === 'p') actions.togglePictureInPicture();
    else if (key === 'm') actions.toggleMute();
    else if (key === 's') actions.screenshot();
    else if (key === 'r' && actions.running()) actions.toggleRecording();
    else if (key === 'h') actions.toggleControls();
    else if (key === 'arrowup' || key === 'arrowdown') {
        event.preventDefault();
        actions.stepVolume(key === 'arrowup' ? 0.05 : -0.05);
    } else if (key === ' ' && !target?.closest('button')) {
        event.preventDefault();
        actions.toggleStartStop();
    } else return;
    if (key !== 'h' || actions.controlsVisible()) actions.pokeControls();
}
