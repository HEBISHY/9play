import {
    Component,
    ElementRef,
    OnDestroy,
    signal,
    viewChild,
    ChangeDetectionStrategy,
} from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';

interface CaptureDevice {
    deviceId: string;
    label: string;
}

const VIDEO_KEY = '9play.capture.videoDeviceId';
const AUDIO_KEY = '9play.capture.audioDeviceId';

/**
 * External input: an HDMI/USB capture device (or a camera) opened with
 * getUserMedia and played in-app, audio included — the PotPlayer use
 * case, inside 9PLAY. Device choice is remembered; nothing is recorded
 * or sent anywhere.
 */
@Component({
    selector: 'app-capture-input',
    templateUrl: './capture-input.component.html',
    styleUrl: './capture-input.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [MatButton, MatIcon, TranslatePipe],
})
export class CaptureInputComponent implements OnDestroy {
    private readonly video =
        viewChild.required<ElementRef<HTMLVideoElement>>('video');
    private stream: MediaStream | null = null;

    readonly videoDevices = signal<CaptureDevice[]>([]);
    readonly audioDevices = signal<CaptureDevice[]>([]);
    readonly videoDeviceId = signal(localStorage.getItem(VIDEO_KEY) ?? '');
    readonly audioDeviceId = signal(localStorage.getItem(AUDIO_KEY) ?? '');
    readonly running = signal(false);
    readonly muted = signal(false);
    readonly errorKey = signal<string | null>(null);

    async start(): Promise<void> {
        this.errorKey.set(null);
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: {
                    ...(this.videoDeviceId()
                        ? { deviceId: { exact: this.videoDeviceId() } }
                        : {}),
                    width: { ideal: 1920 },
                    height: { ideal: 1080 },
                    frameRate: { ideal: 60 },
                },
                audio: {
                    ...(this.audioDeviceId()
                        ? { deviceId: { exact: this.audioDeviceId() } }
                        : {}),
                    echoCancellation: false,
                    noiseSuppression: false,
                    autoGainControl: false,
                },
            });
            this.stopTracks();
            this.stream = stream;
            const el = this.video().nativeElement;
            el.srcObject = stream;
            el.muted = this.muted();
            await el.play();
            this.running.set(true);
            await this.refreshDevices(stream);
        } catch {
            this.errorKey.set('CAPTURE.ERROR');
            this.running.set(false);
        }
    }

    stop(): void {
        this.stopTracks();
        this.video().nativeElement.srcObject = null;
        this.running.set(false);
    }

    async onVideoChange(event: Event): Promise<void> {
        const id = (event.target as HTMLSelectElement).value;
        this.videoDeviceId.set(id);
        localStorage.setItem(VIDEO_KEY, id);
        if (this.running()) await this.start();
    }

    async onAudioChange(event: Event): Promise<void> {
        const id = (event.target as HTMLSelectElement).value;
        this.audioDeviceId.set(id);
        localStorage.setItem(AUDIO_KEY, id);
        if (this.running()) await this.start();
    }

    toggleMute(): void {
        this.muted.update((m) => !m);
        this.video().nativeElement.muted = this.muted();
    }

    fullscreen(): void {
        void this.video().nativeElement.requestFullscreen?.();
    }

    ngOnDestroy(): void {
        this.stopTracks();
    }

    private stopTracks(): void {
        this.stream?.getTracks().forEach((t) => t.stop());
        this.stream = null;
    }

    private async refreshDevices(stream: MediaStream): Promise<void> {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const map = (kind: MediaDeviceKind, fallback: string) =>
            devices
                .filter((d) => d.kind === kind)
                .map((d, i) => ({
                    deviceId: d.deviceId,
                    label: d.label || `${fallback} ${i + 1}`,
                }));
        this.videoDevices.set(map('videoinput', 'Camera'));
        this.audioDevices.set(map('audioinput', 'Audio'));
        const v = stream.getVideoTracks()[0]?.getSettings().deviceId;
        const a = stream.getAudioTracks()[0]?.getSettings().deviceId;
        if (v) {
            this.videoDeviceId.set(v);
            localStorage.setItem(VIDEO_KEY, v);
        }
        if (a) {
            this.audioDeviceId.set(a);
            localStorage.setItem(AUDIO_KEY, a);
        }
    }
}
