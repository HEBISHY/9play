import { computed, type Signal } from '@angular/core';
import {
    WebVideoControlsAdapter,
    type PlayerController,
    type PlayerControlsCapabilities,
    type PlayerControlsCommands,
    type PlayerControlsState,
} from '@iptvnator/ui/playback/player-controls';

export interface CapturePlayerDeps {
    /** Capture device is open (live or signal lost). */
    running: Signal<boolean>;
    /** Opening the device right now. */
    starting: Signal<boolean>;
    recording: Signal<boolean>;
    recordSeconds: Signal<number>;
    canRecord: Signal<boolean>;
    /** Authoritative volume (0 while muted) from capture settings. */
    volume: Signal<number>;
    /** Play button with no device open: start the capture. */
    start: () => void;
    /** Volume through capture settings, so it persists like before. */
    setVolume: (value: number) => void;
    toggleRecording: () => void;
}

/**
 * The external-input player IS the main player: the same shared controls
 * bar (thin, auto-hiding), the same buttons, native picture-in-picture
 * with the floating mini-window fallback, and the same fullscreen.
 *
 * It is a thin wrapper over the web-video adapter every other <video>
 * player uses, with only the capture-specific truth overridden:
 * - live: no seek, no speed, no tracks/quality (a capture device has none);
 * - play with nothing open starts the device instead of unpausing;
 * - volume persists through capture settings;
 * - recording is the capture recorder, shown with the shared REC button.
 *
 * What stays capture-only lives outside the bottom bar: device/quality/fit
 * pickers (side panel + settings drawer) and screenshot (top bar), because
 * the shared player has no such concepts.
 */
export class CapturePlayerController implements PlayerController {
    private readonly adapter = new WebVideoControlsAdapter();

    readonly capabilities: Signal<PlayerControlsCapabilities> = computed(
        () => ({
            ...this.adapter.capabilities(),
            seek: false,
            audioTracks: false,
            subtitles: false,
            externalSubtitles: false,
            subtitleDelay: false,
            subtitleStyle: false,
            qualityLevels: false,
            playbackSpeed: false,
            aspectRatio: false,
            // Fit stays the persisted capture setting (contain/cover in
            // the drawer); the shared fit modes would be a second truth.
            videoFit: false,
            recording: this.deps.canRecord(),
            seriesNavigation: false,
            liveEdge: false,
            pictureAdjust: false,
        })
    );

    readonly state: Signal<PlayerControlsState> = computed(() => {
        const state = this.adapter.state();
        return {
            ...state,
            status: this.deps.starting()
                ? 'loading'
                : this.deps.running()
                  ? state.status === 'idle'
                      ? 'playing'
                      : state.status
                  : 'idle',
            isLive: true,
            volume: this.deps.volume(),
            canSeek: false,
            durationSeconds: null,
            recording: {
                active: this.deps.recording(),
                elapsedSeconds: this.deps.recordSeconds(),
                message: null,
            },
        };
    });

    readonly commands: PlayerControlsCommands = {
        ...this.adapter.commands,
        togglePlay: () => {
            if (!this.deps.running()) {
                this.deps.start();
                return;
            }
            this.adapter.commands.togglePlay();
        },
        seekTo: () => undefined,
        seekBy: () => undefined,
        setVolume: (value) => this.deps.setVolume(value),
        setPlaybackSpeed: () => undefined,
        toggleRecording: () => this.deps.toggleRecording(),
    };

    readonly streamStats = this.adapter.streamStats;

    constructor(private readonly deps: CapturePlayerDeps) {}

    attach(video: HTMLVideoElement): void {
        this.adapter.attach(video, { isLive: () => true });
    }

    detach(): void {
        this.adapter.detach();
    }

    /** Whether picture-in-picture (native or mini-window) is active. */
    pictureInPictureActive(): boolean {
        return this.state().pictureInPictureActive;
    }

    togglePictureInPicture(): Promise<boolean> {
        const result = this.adapter.commands.togglePictureInPicture();
        return Promise.resolve(result ?? this.pictureInPictureActive());
    }
}
