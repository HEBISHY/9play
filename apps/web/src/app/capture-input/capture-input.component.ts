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
import { captureErrorKey, formatElapsed } from './capture-input.utils';
import { CaptureSettings } from './capture-input.settings';
import { CaptureOverlay, handleCaptureKey } from './capture-input.controls';
import { CaptureDevicePickerComponent } from './capture-device-picker.component';
import { CaptureDeviceMemory } from './capture-input.devices';
import { CapturePlayerController } from './capture-input.player';
import {
    PlayerControlsComponent,
    isPointerInBottomRevealZone,
} from '@iptvnator/ui/playback/player-controls';
import {
    CaptureMonitor,
    CaptureRecorder,
    acquireCaptureStream,
    saveCaptureScreenshot,
} from './capture-input.media';

type CaptureStatus = 'checking' | 'idle' | 'starting' | 'live' | 'lost';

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
        // The main player's own controls bar: capture is the same player.
        PlayerControlsComponent,
    ],
})
export class CaptureInputComponent implements AfterViewInit, OnDestroy {
    private readonly video =
        viewChild.required<ElementRef<HTMLVideoElement>>('video');
    private readonly stage =
        viewChild.required<ElementRef<HTMLElement>>('stage');

    private readonly deviceMemory = new CaptureDeviceMemory();
    readonly videoDevices = this.deviceMemory.videoDevices;
    readonly audioDevices = this.deviceMemory.audioDevices;
    readonly videoDeviceId = this.deviceMemory.videoId;
    readonly audioDeviceId = this.deviceMemory.audioId;
    readonly videoOptions = this.deviceMemory.videoOptions;
    readonly audioOptions = this.deviceMemory.audioOptions;
    private readonly settings = new CaptureSettings();
    readonly muted = this.settings.muted;
    readonly volume = this.settings.volume;
    readonly volumePercent = this.settings.volumePercent;
    readonly quality = this.settings.quality;
    readonly fit = this.settings.fit;
    readonly status = signal<CaptureStatus>('checking');
    readonly running = computed(
        () => this.status() === 'live' || this.status() === 'lost'
    );
    readonly signalMuted = signal(false);
    /** True until the first frames arrive (or a short grace passes):
     *  the picture is "waiting for signal", never "no input" yet. */
    readonly signalPending = signal(false);
    readonly pipActive = computed(
        () => this.player.state().pictureInPictureActive
    );
    readonly hasAudio = signal(false);
    readonly errorKey = signal<string | null>(null);
    readonly isFullscreen = signal(false);
    readonly settingsOpen = signal(false);
    private readonly overlay = new CaptureOverlay(
        () => this.stage().nativeElement,
        () => this.running(),
        () => this.settingsOpen()
    );
    readonly controlsVisible = this.overlay.controlsVisible;
    readonly noticeKey = this.overlay.noticeKey;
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
    private userStopped = false;
    private signalTimer: ReturnType<typeof setTimeout> | null = null;
    /**
     * The shared main-player controls, bound to the capture <video>:
     * same thin auto-hiding bottom bar, PiP, fullscreen and buttons as
     * every other player in the app.
     */
    readonly player = new CapturePlayerController({
        running: this.running,
        starting: computed(
            () => this.status() === 'starting' || this.status() === 'checking'
        ),
        recording: this.recording,
        recordSeconds: this.recordSeconds,
        canRecord: this.canRecord,
        volume: computed(() => (this.muted() ? 0 : this.volume())),
        start: () => void this.start(),
        setVolume: (value) => this.setVolume(value),
        toggleRecording: () => this.toggleRecording(),
    });
    private readonly playerControls = viewChild(PlayerControlsComponent);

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
    private readonly onDeviceChange = () => void this.onDevicesChanged();

    ngAfterViewInit(): void {
        this.applyVolume();
        document.addEventListener('fullscreenchange', this.onFullscreenChange);
        navigator.mediaDevices?.addEventListener(
            'devicechange',
            this.onDeviceChange
        );
        this.player.attach(this.video().nativeElement);
        void this.autoStart();
    }

    /**
     * Open the tab and the picture is just there: reconcile the
     * remembered device (id may have changed), then start it with
     * sound. Any failure lands in the normal idle state with the
     * error message and a Start button — no retry loop.
     */
    private async autoStart(): Promise<void> {
        const generation = this.generation;
        await this.refreshDevices().catch(() => undefined);
        if (generation !== this.generation) return;
        await this.start();
    }

    private async onDevicesChanged(): Promise<void> {
        await this.refreshDevices();
        // Plugged in after opening the tab: start it, unless the user
        // stopped on purpose or permission was denied.
        if (
            this.status() === 'idle' &&
            !this.userStopped &&
            this.errorKey() === 'CAPTURE.ERROR_NOT_FOUND' &&
            this.videoDevices().length > 0
        )
            await this.start();
    }

    ngOnDestroy(): void {
        this.generation++;
        this.player.detach();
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
        this.overlay.destroy();
        if (this.signalTimer) clearTimeout(this.signalTimer);
    }

    async start(): Promise<void> {
        if (this.status() === 'starting') return;
        const generation = ++this.generation;
        this.userStopped = false;
        this.status.set('starting');
        this.errorKey.set(null);
        let acquired: MediaStream | null = null;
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
            acquired = stream;
            this.stopRecording();
            this.teardownStream();
            this.stream = stream;
            this.resolution.set(null);
            this.fps.set(null);
            this.signalPending.set(true);
            this.hasAudio.set(stream.getAudioTracks().length > 0);
            const el = this.video().nativeElement;
            el.srcObject = stream;
            this.applyVolume();
            const autoplayMuted = await this.playWithFallback(el);
            this.status.set('live');
            this.signalMuted.set(stream.getVideoTracks()[0]?.muted ?? false);
            this.armSignalGrace();
            this.watchTracks(stream);
            this.monitor.start(stream, el);
            this.updateResolution();
            this.pokeControls();
            if (autoplayMuted) this.showNotice('CAPTURE.AUTOPLAY_MUTED');
            else if (audioMissing) this.showNotice('CAPTURE.AUDIO_MISSING');
            await this.refreshDevices(stream);
        } catch (error) {
            if (generation !== this.generation) return;
            if (acquired && this.stream === acquired) {
                // Opened but could not play: leave nothing running.
                this.teardownStream();
                this.video().nativeElement.srcObject = null;
                this.signalPending.set(false);
            }
            this.status.set(this.stream ? 'live' : 'idle');
            this.errorKey.set(captureErrorKey(error));
            this.overlay.show();
        }
    }

    /**
     * Play with sound; if the browser blocks unmuted autoplay (no
     * user gesture yet), fall back to muted playback and say so —
     * the picture still appears, one tap on volume brings sound.
     * The muted state is not persisted, so the next open tries
     * sound again.
     */
    private async playWithFallback(el: HTMLVideoElement): Promise<boolean> {
        try {
            await el.play();
            return false;
        } catch (error) {
            const name = (error as { name?: string } | null)?.name;
            if (name !== 'NotAllowedError' || this.muted()) throw error;
            this.settings.muteTemporarily();
            el.muted = true;
            await el.play();
            return true;
        }
    }

    /** After the grace, a muted track may honestly say "no signal". */
    private armSignalGrace(): void {
        if (this.signalTimer) clearTimeout(this.signalTimer);
        this.signalTimer = setTimeout(
            () => this.signalPending.set(false),
            3000
        );
    }

    onPlaying(): void {
        if (!this.signalMuted()) this.signalPending.set(false);
        this.updateResolution();
    }

    stop(): void {
        this.generation++;
        this.userStopped = true;
        if (this.pipActive()) void this.player.togglePictureInPicture();
        this.stopRecording();
        this.teardownStream();
        this.video().nativeElement.srcObject = null;
        this.status.set('idle');
        this.signalPending.set(false);
        this.resolution.set(null);
        this.fps.set(null);
        this.overlay.show();
    }

    async onVideoChange(id: string): Promise<void> {
        await this.changeDevice('video', id);
    }

    async onAudioChange(id: string): Promise<void> {
        await this.changeDevice('audio', id);
    }

    private async changeDevice(
        kind: 'video' | 'audio',
        id: string
    ): Promise<void> {
        const options =
            kind === 'video' ? this.videoOptions() : this.audioOptions();
        this.deviceMemory.remember(
            kind,
            id,
            options.find((d) => d.deviceId === id)?.label ?? ''
        );
        if (this.running() || !this.userStopped) await this.start();
    }

    async onQualityChange(value: string): Promise<void> {
        if (this.settings.setQuality(value) && this.running())
            await this.start();
    }

    onFitChange(value: string): void {
        this.settings.setFit(value);
    }

    setVolume(value: number): void {
        this.settings.setVolume(value);
        this.applyVolume();
    }

    async togglePictureInPicture(): Promise<void> {
        if (!this.running() && !this.pipActive()) return;
        const wasActive = this.pipActive();
        const active = await this.player.togglePictureInPicture();
        if (active === wasActive) this.showNotice('CAPTURE.PIP_UNSUPPORTED');
        this.pokeControls();
    }

    async toggleFullscreen(): Promise<void> {
        if (this.pipActive()) await this.player.togglePictureInPicture();
        try {
            if (document.fullscreenElement) await document.exitFullscreen();
            else await this.stage().nativeElement.requestFullscreen();
        } catch {
            this.showNotice('CAPTURE.FULLSCREEN_ERROR');
        }
        this.pokeControls();
    }

    screenshot(): void {
        if (!this.running()) return;
        if (!saveCaptureScreenshot(this.video().nativeElement)) return;
        this.flash.set(true);
        setTimeout(() => this.flash.set(false), 200);
        this.showNotice('CAPTURE.SCREENSHOT_SAVED');
    }

    toggleRecording(): void {
        if (this.recording()) this.stopRecording();
        else this.startRecording();
    }

    pokeControls(): void {
        this.overlay.poke();
        // Keep the shared bottom bar in step with the top bar; while the
        // settings drawer is open both stay up.
        this.playerControls()?.reveal({
            scheduleHide: !this.settingsOpen(),
        });
    }

    /**
     * Mouse movement reveals by zone, never from anywhere: the bottom
     * strip raises both bars, the top strip (or the top bar / drawer
     * itself) only the top bar, and the middle of the picture neither.
     * Resting the mouse on either bar pins the overlay bars up.
     */
    onMouseMove(event: MouseEvent): void {
        const target = event.target as HTMLElement | null;
        const overBar = Boolean(
            target?.closest(
                '.capture__topbar, .capture__drawer, .player-controls__bar'
            )
        );
        this.overlay.setHovered(overBar);
        if (overBar) {
            this.overlay.poke();
            return;
        }
        const rect = this.stage().nativeElement.getBoundingClientRect();
        const insideStage =
            event.clientX >= rect.left &&
            event.clientX <= rect.right &&
            event.clientY >= rect.top &&
            event.clientY <= rect.bottom;
        if (!insideStage) return;
        if (isPointerInBottomRevealZone(rect, event.clientY)) {
            this.pokeControls();
        } else if (event.clientY <= rect.top + Math.min(96, rect.height / 4)) {
            // Top strip: top bar only — the bottom bar keeps its own timer.
            this.overlay.poke();
        }
    }

    onStageLeave(): void {
        this.overlay.setHovered(false);
        this.overlay.leave();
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
        if (el.videoWidth && !this.signalMuted()) this.signalPending.set(false);
    }

    @HostListener('document:keydown', ['$event'])
    onKeydown(event: KeyboardEvent): void {
        handleCaptureKey(event, {
            togglePictureInPicture: () => void this.togglePictureInPicture(),
            screenshot: () => this.screenshot(),
            toggleRecording: () => this.toggleRecording(),
            running: () => this.running(),
            pokeControls: () => this.pokeControls(),
        });
    }

    private watchTracks(stream: MediaStream): void {
        const videoTrack = stream.getVideoTracks()[0];
        if (!videoTrack) return;
        videoTrack.onended = () => {
            if (this.stream !== stream) return;
            this.stopRecording();
            this.signalPending.set(false);
            this.status.set('lost');
            this.overlay.show();
        };
        videoTrack.onmute = () => {
            if (this.stream === stream) this.signalMuted.set(true);
        };
        videoTrack.onunmute = () => {
            if (this.stream !== stream) return;
            this.signalMuted.set(false);
            this.signalPending.set(false);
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
        this.overlay.showNotice(key);
    }

    async refreshDevices(stream?: MediaStream): Promise<void> {
        await this.deviceMemory.refresh(stream ?? this.stream);
    }
}
