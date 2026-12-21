import {
    AfterViewInit,
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    HostListener,
    OnDestroy,
    computed,
    signal,
    viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import {
    CAPTURE_QUALITIES,
    CaptureFit,
    CaptureQuality,
    captureErrorKey,
    captureFileName,
    clampVolume,
    downloadBlob,
    formatElapsed,
    isCaptureQuality,
    withSavedDevice,
} from './capture-input.utils';
import { CaptureDevicePickerComponent } from './capture-device-picker.component';
import { CaptureDeviceMemory } from './capture-input.devices';
import {
    CaptureMonitor,
    CaptureRecorder,
    acquireCaptureStream,
} from './capture-input.media';

interface CaptureDevice {
    deviceId: string;
    label: string;
}

type CaptureStatus = 'idle' | 'starting' | 'live' | 'lost';

const KEYS = {
    volume: '9play.capture.volume',
    muted: '9play.capture.muted',
    quality: '9play.capture.quality',
    fit: '9play.capture.fit',
} as const;

/**
 * External input: an HDMI/USB capture device (or a camera) opened with
 * getUserMedia and played in-app, audio included — the PotPlayer use
 * case, inside 9PLAY. Device/quality/volume choices are remembered;
 * nothing leaves the machine (screenshots/recordings download locally).
 */
@Component({
    selector: 'app-capture-input',
    templateUrl: './capture-input.component.html',
    styleUrl: './capture-input.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        MatButton,
        MatIcon,
        NgTemplateOutlet,
        TranslatePipe,
        CaptureDevicePickerComponent,
    ],
})
export class CaptureInputComponent implements AfterViewInit, OnDestroy {
    private readonly video =
        viewChild.required<ElementRef<HTMLVideoElement>>('video');
    private readonly stage =
        viewChild.required<ElementRef<HTMLElement>>('stage');

    readonly qualities = CAPTURE_QUALITIES;
    private readonly deviceMemory = new CaptureDeviceMemory();
    readonly videoDevices = signal<CaptureDevice[]>([]);
    readonly audioDevices = signal<CaptureDevice[]>([]);
    readonly videoDeviceId = this.deviceMemory.videoId;
    readonly audioDeviceId = this.deviceMemory.audioId;
    /** Picker options keep the remembered device visible by name. */
    readonly videoOptions = computed(() =>
        withSavedDevice(
            this.videoDevices(),
            this.videoDeviceId(),
            this.deviceMemory.videoLabel()
        )
    );
    readonly audioOptions = computed(() =>
        withSavedDevice(
            this.audioDevices(),
            this.audioDeviceId(),
            this.deviceMemory.audioLabel()
        )
    );
    readonly status = signal<CaptureStatus>('idle');
    readonly running = computed(
        () => this.status() === 'live' || this.status() === 'lost'
    );
    readonly signalMuted = signal(false);
    readonly hasAudio = signal(false);
    readonly errorKey = signal<string | null>(null);
    readonly noticeKey = signal<string | null>(null);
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
    readonly isFullscreen = signal(false);
    readonly controlsVisible = signal(true);
    readonly settingsOpen = signal(false);
    readonly resolution = signal<{ width: number; height: number } | null>(
        null
    );
    readonly fps = signal<number | null>(null);
    readonly audioLevel = signal(0);
    readonly recording = signal(false);
    readonly recordSeconds = signal(0);
    readonly recordTime = computed(() => formatElapsed(this.recordSeconds()));
    readonly canRecord = signal(CaptureRecorder.supported);
    readonly flash = signal(false);

    private stream: MediaStream | null = null;
    private generation = 0;
    private hideTimer: ReturnType<typeof setTimeout> | null = null;
    private noticeTimer: ReturnType<typeof setTimeout> | null = null;
    private readonly monitor = new CaptureMonitor(
        (fps) => this.fps.set(fps),
        (level) => this.audioLevel.set(level)
    );
    private readonly recorder = new CaptureRecorder(
        (seconds) => this.recordSeconds.set(seconds),
        () => this.showNotice('CAPTURE.RECORDING_SAVED')
    );

    private readonly onFullscreenChange = () =>
        this.isFullscreen.set(
            document.fullscreenElement === this.stage().nativeElement
        );
    private readonly onDeviceChange = () => void this.refreshDevices();

    ngAfterViewInit(): void {
        this.applyVolume();
        document.addEventListener('fullscreenchange', this.onFullscreenChange);
        navigator.mediaDevices?.addEventListener(
            'devicechange',
            this.onDeviceChange
        );
        void this.refreshDevices();
    }

    ngOnDestroy(): void {
        this.generation++;
        this.stopRecording();
        this.teardownStream();
        document.removeEventListener(
            'fullscreenchange',
            this.onFullscreenChange
        );
        navigator.mediaDevices?.removeEventListener(
            'devicechange',
            this.onDeviceChange
        );
        if (this.hideTimer) clearTimeout(this.hideTimer);
        if (this.noticeTimer) clearTimeout(this.noticeTimer);
    }

    async start(): Promise<void> {
        if (this.status() === 'starting') return;
        const generation = ++this.generation;
        this.status.set('starting');
        this.errorKey.set(null);
        try {
            const { stream, audioMissing } = await acquireCaptureStream(
                this.videoDeviceId(),
                this.audioDeviceId(),
                this.quality()
            );
            if (generation !== this.generation) {
                stream.getTracks().forEach((t) => t.stop());
                return;
            }
            this.stopRecording();
            this.teardownStream();
            this.stream = stream;
            this.hasAudio.set(stream.getAudioTracks().length > 0);
            const el = this.video().nativeElement;
            el.srcObject = stream;
            this.applyVolume();
            await el.play();
            this.status.set('live');
            this.signalMuted.set(false);
            this.watchTracks(stream);
            this.monitor.start(stream, el);
            this.updateResolution();
            this.pokeControls();
            if (audioMissing) this.showNotice('CAPTURE.AUDIO_MISSING');
            await this.refreshDevices(stream);
        } catch (error) {
            if (generation !== this.generation) return;
            this.status.set(this.stream ? 'live' : 'idle');
            this.errorKey.set(captureErrorKey(error));
        }
    }

    stop(): void {
        this.generation++;
        this.stopRecording();
        this.teardownStream();
        this.video().nativeElement.srcObject = null;
        this.status.set('idle');
        this.resolution.set(null);
        this.fps.set(null);
        this.controlsVisible.set(true);
    }

    async onVideoChange(id: string): Promise<void> {
        this.deviceMemory.remember(
            'video',
            id,
            this.videoOptions().find((d) => d.deviceId === id)?.label ?? ''
        );
        if (this.running()) await this.start();
    }

    async onAudioChange(id: string): Promise<void> {
        this.deviceMemory.remember(
            'audio',
            id,
            this.audioOptions().find((d) => d.deviceId === id)?.label ?? ''
        );
        if (this.running()) await this.start();
    }

    async onQualityChange(value: string): Promise<void> {
        if (!isCaptureQuality(value)) return;
        this.quality.set(value);
        localStorage.setItem(KEYS.quality, value);
        if (this.running()) await this.start();
    }

    onFitChange(value: string): void {
        this.fit.set(value === 'cover' ? 'cover' : 'contain');
        localStorage.setItem(KEYS.fit, this.fit());
    }

    toggleMute(): void {
        this.muted.update((m) => !m);
        if (!this.muted() && this.volume() === 0) this.volume.set(0.5);
        localStorage.setItem(KEYS.muted, this.muted() ? '1' : '0');
        localStorage.setItem(KEYS.volume, String(this.volume()));
        this.applyVolume();
    }

    onVolumeInput(event: Event): void {
        this.setVolume(Number((event.target as HTMLInputElement).value) / 100);
    }

    setVolume(value: number): void {
        this.volume.set(clampVolume(value));
        this.muted.set(this.volume() === 0);
        localStorage.setItem(KEYS.volume, String(this.volume()));
        localStorage.setItem(KEYS.muted, this.muted() ? '1' : '0');
        this.applyVolume();
    }

    async toggleFullscreen(): Promise<void> {
        try {
            if (document.fullscreenElement) await document.exitFullscreen();
            else await this.stage().nativeElement.requestFullscreen();
        } catch {
            this.showNotice('CAPTURE.FULLSCREEN_ERROR');
        }
        this.pokeControls();
    }

    screenshot(): void {
        const el = this.video().nativeElement;
        if (!this.running() || el.videoWidth === 0) return;
        const canvas = document.createElement('canvas');
        canvas.width = el.videoWidth;
        canvas.height = el.videoHeight;
        canvas.getContext('2d')?.drawImage(el, 0, 0);
        canvas.toBlob((blob) => {
            if (!blob) return;
            downloadBlob(blob, captureFileName('photo', 'png'));
            this.flash.set(true);
            setTimeout(() => this.flash.set(false), 200);
            this.showNotice('CAPTURE.SCREENSHOT_SAVED');
        }, 'image/png');
    }

    toggleRecording(): void {
        if (this.recording()) this.stopRecording();
        else this.startRecording();
    }

    pokeControls(): void {
        this.controlsVisible.set(true);
        if (this.hideTimer) clearTimeout(this.hideTimer);
        if (!this.running()) return;
        this.hideTimer = setTimeout(() => {
            const active = document.activeElement;
            const focusInside =
                active instanceof HTMLElement &&
                active !== this.stage().nativeElement &&
                this.stage().nativeElement.contains(active);
            if (!this.settingsOpen() && !focusInside)
                this.controlsVisible.set(false);
        }, 3000);
    }

    onStageWheel(event: WheelEvent): void {
        if (!this.isFullscreen() || !this.running()) return;
        event.preventDefault();
        this.setVolume(this.volume() + (event.deltaY < 0 ? 0.05 : -0.05));
        this.pokeControls();
    }

    updateResolution(): void {
        const el = this.video().nativeElement;
        this.resolution.set(
            el.videoWidth
                ? { width: el.videoWidth, height: el.videoHeight }
                : null
        );
    }

    @HostListener('document:keydown', ['$event'])
    onKeydown(event: KeyboardEvent): void {
        const target =
            event.target instanceof HTMLElement ? event.target : null;
        if (
            event.metaKey ||
            event.ctrlKey ||
            event.altKey ||
            target?.closest('input, select, textarea, [contenteditable]')
        )
            return;
        const key = event.key.toLowerCase();
        if (key === 'f') void this.toggleFullscreen();
        else if (key === 'm') this.toggleMute();
        else if (key === 's') this.screenshot();
        else if (key === 'r' && this.running()) this.toggleRecording();
        else if (key === 'h') this.controlsVisible.update((v) => !v);
        else if (key === 'arrowup' || key === 'arrowdown') {
            event.preventDefault();
            this.setVolume(this.volume() + (key === 'arrowup' ? 0.05 : -0.05));
        } else if (key === ' ' && !target?.closest('button')) {
            event.preventDefault();
            if (this.running()) this.stop();
            else void this.start();
        } else return;
        if (key !== 'h' || this.controlsVisible()) this.pokeControls();
    }

    private watchTracks(stream: MediaStream): void {
        const videoTrack = stream.getVideoTracks()[0];
        if (!videoTrack) return;
        videoTrack.onended = () => {
            if (this.stream !== stream) return;
            this.stopRecording();
            this.status.set('lost');
            this.controlsVisible.set(true);
        };
        videoTrack.onmute = () => {
            if (this.stream === stream) this.signalMuted.set(true);
        };
        videoTrack.onunmute = () => {
            if (this.stream === stream) this.signalMuted.set(false);
        };
    }

    private startRecording(): void {
        if (this.stream && this.recorder.start(this.stream))
            this.recording.set(true);
    }

    private stopRecording(): void {
        this.recorder.stop();
        this.recording.set(false);
    }

    private teardownStream(): void {
        this.monitor.stop();
        this.stream?.getTracks().forEach((t) => t.stop());
        this.stream = null;
        this.hasAudio.set(false);
    }

    private applyVolume(): void {
        const el = this.video().nativeElement;
        el.volume = this.volume();
        el.muted = this.muted();
    }

    private showNotice(key: string): void {
        this.noticeKey.set(key);
        if (this.noticeTimer) clearTimeout(this.noticeTimer);
        this.noticeTimer = setTimeout(() => this.noticeKey.set(null), 3500);
    }

    async refreshDevices(stream?: MediaStream): Promise<void> {
        const lists = await this.deviceMemory.refresh(stream ?? this.stream);
        if (!lists) return;
        this.videoDevices.set(lists.videoDevices);
        this.audioDevices.set(lists.audioDevices);
    }
}
