import { computed, signal } from '@angular/core';
import {
    CaptureFit,
    CaptureQuality,
    clampVolume,
    isCaptureQuality,
} from './capture-input.utils';

const KEYS = {
    volume: '9play.capture.volume',
    muted: '9play.capture.muted',
    quality: '9play.capture.quality',
    fit: '9play.capture.fit',
} as const;

/** Volume/mute/quality/fit, remembered across restarts. */
export class CaptureSettings {
    readonly muted = signal(localStorage.getItem(KEYS.muted) === '1');
    readonly volume = signal(
        clampVolume(Number(localStorage.getItem(KEYS.volume) ?? 1))
    );
    readonly volumePercent = computed(() =>
        Math.round((this.muted() ? 0 : this.volume()) * 100)
    );
    readonly quality = signal<CaptureQuality>(
        isCaptureQuality(localStorage.getItem(KEYS.quality))
            ? (localStorage.getItem(KEYS.quality) as CaptureQuality)
            : 'auto'
    );
    readonly fit = signal<CaptureFit>(
        localStorage.getItem(KEYS.fit) === 'cover' ? 'cover' : 'contain'
    );

    toggleMute(): void {
        this.muted.update((m) => !m);
        if (!this.muted() && this.volume() === 0) this.volume.set(0.5);
        this.persistVolume();
    }

    setVolume(value: number): void {
        this.volume.set(clampVolume(value));
        this.muted.set(this.volume() === 0);
        this.persistVolume();
    }

    /** Autoplay fallback: mute for now, but do not persist it. */
    muteTemporarily(): void {
        this.muted.set(true);
    }

    setQuality(value: string): boolean {
        if (!isCaptureQuality(value)) return false;
        this.quality.set(value);
        localStorage.setItem(KEYS.quality, value);
        return true;
    }

    setFit(value: string): void {
        this.fit.set(value === 'cover' ? 'cover' : 'contain');
        localStorage.setItem(KEYS.fit, this.fit());
    }

    private persistVolume(): void {
        localStorage.setItem(KEYS.muted, this.muted() ? '1' : '0');
        localStorage.setItem(KEYS.volume, String(this.volume()));
    }
}
