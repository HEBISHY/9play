import { computed, signal } from '@angular/core';
import {
    CaptureDeviceOption,
    dedupeDevices,
    resolveSavedDevice,
    withSavedDevice,
} from './capture-input.utils';

const KEYS = {
    video: '9play.capture.videoDeviceId',
    audio: '9play.capture.audioDeviceId',
    videoLabel: '9play.capture.videoDeviceLabel',
    audioLabel: '9play.capture.audioDeviceLabel',
} as const;

/**
 * Remembers the last video/audio device (id + label) across restarts
 * and restores it on open — by id, or by name when Chromium hands out
 * a new deviceId after a restart/replug.
 */
export class CaptureDeviceMemory {
    readonly videoId = signal(localStorage.getItem(KEYS.video) ?? '');
    readonly audioId = signal(localStorage.getItem(KEYS.audio) ?? '');
    readonly videoLabel = signal(localStorage.getItem(KEYS.videoLabel) ?? '');
    readonly audioLabel = signal(localStorage.getItem(KEYS.audioLabel) ?? '');
    readonly videoDevices = signal<CaptureDeviceOption[]>([]);
    readonly audioDevices = signal<CaptureDeviceOption[]>([]);
    /** Picker options keep the remembered device visible by name. */
    readonly videoOptions = computed(() =>
        withSavedDevice(this.videoDevices(), this.videoId(), this.videoLabel())
    );
    readonly audioOptions = computed(() =>
        withSavedDevice(this.audioDevices(), this.audioId(), this.audioLabel())
    );

    remember(kind: 'video' | 'audio', id: string, label: string): void {
        // Pre-permission enumerations invent "Camera 1" labels; never
        // let one overwrite the real remembered name.
        if (/^(Camera|Audio) \d+$/.test(label))
            label = kind === 'video' ? this.videoLabel() : this.audioLabel();
        if (kind === 'video') {
            this.videoId.set(id);
            this.videoLabel.set(id ? label : '');
            localStorage.setItem(KEYS.video, id);
            localStorage.setItem(KEYS.videoLabel, id ? label : '');
        } else {
            this.audioId.set(id);
            this.audioLabel.set(id ? label : '');
            localStorage.setItem(KEYS.audio, id);
            localStorage.setItem(KEYS.audioLabel, id ? label : '');
        }
    }

    /**
     * Enumerate, dedupe and reconcile with the remembered devices.
     * A remembered device that is truly gone stays shown by name;
     * starting the stream falls back safely to the system default.
     */
    async refresh(activeStream: MediaStream | null): Promise<void> {
        if (!navigator.mediaDevices?.enumerateDevices) return;
        const devices = await navigator.mediaDevices
            .enumerateDevices()
            .catch(() => [] as MediaDeviceInfo[]);
        const map = (kind: MediaDeviceKind, fallback: string) =>
            dedupeDevices(
                devices
                    .filter((d) => d.kind === kind)
                    .map((d, i) => ({
                        deviceId: d.deviceId,
                        label: d.label || `${fallback} ${i + 1}`,
                    }))
            );
        const videoDevices = map('videoinput', 'Camera');
        const audioDevices = map('audioinput', 'Audio');

        const savedVideo = resolveSavedDevice(
            videoDevices,
            this.videoId(),
            this.videoLabel()
        );
        if (savedVideo)
            this.remember('video', savedVideo.deviceId, savedVideo.label);
        const savedAudio = resolveSavedDevice(
            audioDevices,
            this.audioId(),
            this.audioLabel()
        );
        if (savedAudio)
            this.remember('audio', savedAudio.deviceId, savedAudio.label);

        this.rememberActive(
            'video',
            activeStream?.getVideoTracks()[0],
            videoDevices
        );
        this.rememberActive(
            'audio',
            activeStream?.getAudioTracks()[0],
            audioDevices
        );
        this.videoDevices.set(videoDevices);
        this.audioDevices.set(audioDevices);
    }

    private rememberActive(
        kind: 'video' | 'audio',
        track: MediaStreamTrack | undefined,
        devices: CaptureDeviceOption[]
    ): void {
        const id = track?.getSettings().deviceId;
        if (!track || !id) return;
        const label =
            track.label || devices.find((d) => d.deviceId === id)?.label || '';
        this.remember(kind, id, label);
    }
}
