import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { CaptureInputComponent } from './capture-input.component';

function fakeTrack(kind: string, deviceId: string, muted = false) {
    return {
        kind,
        muted,
        label: kind === 'video' ? 'USB Capture' : 'USB Audio',
        stop: jest.fn(),
        getSettings: () => ({ deviceId, frameRate: 30 }),
        onended: null,
        onmute: null,
        onunmute: null,
    };
}

function fakeStream(videoMuted = false) {
    const video = fakeTrack('video', 'cam-1', videoMuted);
    const audio = fakeTrack('audio', 'mic-1');
    return {
        video,
        audio,
        stream: {
            getTracks: () => [video, audio],
            getVideoTracks: () => [video],
            getAudioTracks: () => [audio],
        } as unknown as MediaStream,
    };
}

const DEVICES = [
    { kind: 'videoinput', deviceId: 'cam-1', label: 'USB Capture' },
    { kind: 'audioinput', deviceId: 'mic-1', label: 'USB Audio' },
];

/** Flush the autostart promise chain (all mocks settle in microtasks). */
async function settle(): Promise<void> {
    for (let i = 0; i < 30; i++) await Promise.resolve();
}

describe('CaptureInputComponent', () => {
    let fixture: ComponentFixture<CaptureInputComponent>;
    let component: CaptureInputComponent;
    let getUserMedia: jest.Mock;
    let enumerateDevices: jest.Mock;
    let play: jest.SpyInstance;
    let deviceChangeHandler: (() => void) | null;

    const create = () => {
        fixture = TestBed.createComponent(CaptureInputComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    };
    const text = () => fixture.nativeElement.textContent as string;
    const videoEl = () =>
        fixture.nativeElement.querySelector('video') as HTMLVideoElement;

    beforeEach(async () => {
        localStorage.clear();
        getUserMedia = jest.fn();
        enumerateDevices = jest.fn(async () => DEVICES);
        deviceChangeHandler = null;
        Object.defineProperty(navigator, 'mediaDevices', {
            configurable: true,
            value: {
                getUserMedia,
                enumerateDevices,
                addEventListener: jest.fn(
                    (_event: string, handler: () => void) => {
                        deviceChangeHandler = handler;
                    }
                ),
                removeEventListener: jest.fn(),
            },
        });
        play = jest
            .spyOn(HTMLVideoElement.prototype, 'play')
            .mockResolvedValue(undefined);
        await TestBed.configureTestingModule({
            imports: [CaptureInputComponent, TranslateModule.forRoot()],
        }).compileComponents();
    });

    afterEach(() => {
        fixture?.destroy();
        delete (window as { documentPictureInPicture?: unknown })
            .documentPictureInPicture;
        jest.restoreAllMocks();
        jest.useRealTimers();
    });

    it('auto-starts on open with the saved video+audio device', async () => {
        localStorage.setItem('9play.capture.videoDeviceId', 'cam-1');
        localStorage.setItem('9play.capture.videoDeviceLabel', 'USB Capture');
        localStorage.setItem('9play.capture.audioDeviceId', 'mic-1');
        localStorage.setItem('9play.capture.audioDeviceLabel', 'USB Audio');
        getUserMedia.mockResolvedValue(fakeStream().stream);
        create();
        await settle();
        fixture.detectChanges();

        expect(getUserMedia).toHaveBeenCalledTimes(1);
        const constraints = getUserMedia.mock.calls[0][0];
        expect(constraints.video.deviceId).toEqual({ exact: 'cam-1' });
        expect(constraints.audio.deviceId).toEqual({ exact: 'mic-1' });
        expect(constraints.audio.echoCancellation).toBe(false);
        expect(component.status()).toBe('live');
        expect(component.hasAudio()).toBe(true);
        expect(component.fps()).toBe(30);
        expect(component.videoDevices()[0].label).toBe('USB Capture');
        expect(
            fixture.nativeElement.querySelector('.capture__status--live')
        ).not.toBeNull();
    });

    it('shows checking, never "no input", until the device is checked', async () => {
        let resolveStream: (stream: MediaStream) => void = () => undefined;
        getUserMedia.mockReturnValue(
            new Promise<MediaStream>((resolve) => {
                resolveStream = resolve;
            })
        );
        create();
        await settle();
        fixture.detectChanges();

        expect(component.status()).toBe('starting');
        expect(text()).toContain('CAPTURE.STARTING');
        expect(text()).not.toContain('CAPTURE.IDLE');
        expect(text()).not.toContain('CAPTURE.EMPTY');

        resolveStream(fakeStream().stream);
        await settle();
        fixture.detectChanges();
        expect(component.status()).toBe('live');
        // No frames yet in jsdom: waiting for signal, not "no signal".
        expect(component.signalPending()).toBe(true);
        expect(text()).toContain('CAPTURE.WAITING_SIGNAL');
        expect(text()).not.toContain('CAPTURE.NO_SIGNAL');

        videoEl().dispatchEvent(new Event('playing'));
        expect(component.signalPending()).toBe(false);
    });

    it('waits a grace period before calling a muted track "no signal"', async () => {
        jest.useFakeTimers();
        getUserMedia.mockResolvedValue(fakeStream(true).stream);
        create();
        await settle();
        fixture.detectChanges();

        expect(component.signalMuted()).toBe(true);
        expect(text()).toContain('CAPTURE.WAITING_SIGNAL');
        expect(text()).not.toContain('CAPTURE.NO_SIGNAL');

        jest.advanceTimersByTime(3100);
        fixture.detectChanges();
        expect(component.signalPending()).toBe(false);
        expect(text()).toContain('CAPTURE.NO_SIGNAL');
    });

    it('falls back to muted playback when autoplay with sound is blocked', async () => {
        getUserMedia.mockResolvedValue(fakeStream().stream);
        play.mockRejectedValueOnce(
            Object.assign(new Error('blocked'), { name: 'NotAllowedError' })
        ).mockResolvedValue(undefined);
        create();
        await settle();

        expect(component.status()).toBe('live');
        expect(component.muted()).toBe(true);
        expect(component.noticeKey()).toBe('CAPTURE.AUTOPLAY_MUTED');
        // Not persisted: the next open tries sound again.
        expect(localStorage.getItem('9play.capture.muted')).not.toBe('1');
    });

    it('lands safely in idle when autostart finds no device, then starts on plug-in', async () => {
        const notFound = () =>
            Object.assign(new Error('gone'), { name: 'NotFoundError' });
        enumerateDevices.mockResolvedValueOnce([]).mockResolvedValue(DEVICES);
        getUserMedia
            .mockRejectedValueOnce(notFound())
            .mockRejectedValueOnce(notFound())
            .mockResolvedValue(fakeStream().stream);
        create();
        await settle();
        fixture.detectChanges();

        expect(component.status()).toBe('idle');
        expect(component.errorKey()).toBe('CAPTURE.ERROR_NOT_FOUND');
        expect(component.controlsVisible()).toBe(true);
        expect(text()).toContain('CAPTURE.EMPTY');

        deviceChangeHandler?.();
        await settle();
        expect(component.status()).toBe('live');
    });

    it('does not auto-start after the user stops during checking', async () => {
        getUserMedia.mockResolvedValue(fakeStream().stream);
        create();
        component.stop();
        await settle();

        expect(getUserMedia).not.toHaveBeenCalled();
        expect(component.status()).toBe('idle');
    });

    it('retries with defaults when the saved device is gone', async () => {
        localStorage.setItem('9play.capture.videoDeviceId', 'stale-id');
        getUserMedia
            .mockRejectedValueOnce(
                Object.assign(new Error('gone'), { name: 'NotFoundError' })
            )
            .mockResolvedValueOnce(fakeStream().stream);
        create();
        await settle();

        expect(getUserMedia).toHaveBeenCalledTimes(2);
        expect(component.status()).toBe('live');
        expect(localStorage.getItem('9play.capture.videoDeviceId')).toBe(
            'cam-1'
        );
    });

    it('restores the last device by name when its id changed', async () => {
        localStorage.setItem('9play.capture.videoDeviceId', 'old-id');
        localStorage.setItem('9play.capture.videoDeviceLabel', 'USB Capture');
        localStorage.setItem('9play.capture.audioDeviceId', 'old-audio');
        localStorage.setItem('9play.capture.audioDeviceLabel', 'USB Audio');
        getUserMedia.mockResolvedValue(fakeStream().stream);
        create();
        // Shown by name immediately, not "Default device".
        expect(component.videoOptions()[0].label).toBe('USB Capture');
        await settle();
        // Reconciled by label before autostart opened it.
        expect(getUserMedia.mock.calls[0][0].video.deviceId).toEqual({
            exact: 'cam-1',
        });
        expect(component.videoDeviceId()).toBe('cam-1');
        expect(component.audioDeviceId()).toBe('mic-1');
        expect(localStorage.getItem('9play.capture.videoDeviceLabel')).toBe(
            'USB Capture'
        );
    });

    it('does not retry a permission denial and explains it', async () => {
        getUserMedia.mockRejectedValue(
            Object.assign(new Error('denied'), { name: 'NotAllowedError' })
        );
        create();
        await settle();

        expect(getUserMedia).toHaveBeenCalledTimes(1);
        expect(component.status()).toBe('idle');
        expect(component.errorKey()).toBe('CAPTURE.ERROR_PERMISSION');
    });

    it('persists volume/mute and answers keyboard shortcuts', async () => {
        getUserMedia.mockResolvedValue(fakeStream().stream);
        create();
        await settle();

        component.setVolume(0.4);
        fixture.detectChanges();
        expect(component.volumePercent()).toBe(40);
        expect(localStorage.getItem('9play.capture.volume')).toBe('0.4');

        document.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })
        );
        expect(component.volume()).toBeCloseTo(0.45);

        document.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'm', bubbles: true })
        );
        expect(component.muted()).toBe(true);
        expect(component.volumePercent()).toBe(0);
    });

    it('auto-hides the bars and shows them only on bottom-strip movement', async () => {
        jest.useFakeTimers();
        getUserMedia.mockResolvedValue(fakeStream().stream);
        create();
        await settle();
        fixture.detectChanges();
        expect(component.isFullscreen()).toBe(false);

        expect(component.controlsVisible()).toBe(true);
        // The bottom bar is the main player's shared controls.
        expect(
            fixture.nativeElement.querySelector('app-player-controls')
        ).not.toBeNull();
        jest.advanceTimersByTime(3100);
        fixture.detectChanges();
        expect(component.controlsVisible()).toBe(false);
        expect(
            fixture.nativeElement.querySelector(
                '.capture__topbar.capture__bar--hidden'
            )
        ).not.toBeNull();

        // Movement over the middle of the picture brings nothing back.
        const stage = fixture.nativeElement.querySelector('.capture__stage');
        stage.getBoundingClientRect = () =>
            ({
                top: 0,
                bottom: 720,
                height: 720,
                left: 0,
                right: 1280,
                width: 1280,
            }) as DOMRect;
        const section = fixture.nativeElement.querySelector('.capture');
        section.dispatchEvent(
            new MouseEvent('mousemove', {
                bubbles: true,
                clientX: 640,
                clientY: 360,
            })
        );
        expect(component.controlsVisible()).toBe(false);

        // Movement down near the bottom bar brings them back.
        section.dispatchEvent(
            new MouseEvent('mousemove', {
                bubbles: true,
                clientX: 640,
                clientY: 700,
            })
        );
        expect(component.controlsVisible()).toBe(true);

        // Resting the mouse on the top bar pins the bars up...
        fixture.nativeElement.querySelector('.capture__topbar').dispatchEvent(
            new MouseEvent('mousemove', {
                bubbles: true,
                clientX: 640,
                clientY: 20,
            })
        );
        jest.advanceTimersByTime(10000);
        expect(component.controlsVisible()).toBe(true);

        // ...and moving off it into the middle lets them hide again.
        section.dispatchEvent(
            new MouseEvent('mousemove', {
                bubbles: true,
                clientX: 640,
                clientY: 360,
            })
        );
        jest.advanceTimersByTime(3100);
        expect(component.controlsVisible()).toBe(false);
        component.pokeControls();

        // Leaving the picture hides sooner; settings keep them up.
        component.onStageLeave();
        jest.advanceTimersByTime(900);
        expect(component.controlsVisible()).toBe(false);
        component.pokeControls();
        component.settingsOpen.set(true);
        jest.advanceTimersByTime(3100);
        expect(component.controlsVisible()).toBe(true);
    });

    it('puts the settings panel beside the stage in one layout', async () => {
        getUserMedia.mockResolvedValue(fakeStream().stream);
        create();
        await settle();
        fixture.detectChanges();

        const layout = fixture.nativeElement.querySelector('.capture__layout');
        expect(layout.querySelector(':scope > .capture__stage')).not.toBeNull();
        const panel = layout.querySelector(':scope > .capture__panel');
        expect(panel).not.toBeNull();
        expect(
            panel.querySelectorAll('app-capture-device-picker')
        ).toHaveLength(4);
        expect(panel.querySelector('.capture__shortcuts')).not.toBeNull();
    });

    it('floats with the main player picture-in-picture and restores it', async () => {
        getUserMedia.mockResolvedValue(fakeStream().stream);
        create();
        await settle();
        fixture.detectChanges();

        const video = videoEl();
        let pipElement: Element | null = null;
        Object.defineProperty(document, 'pictureInPictureEnabled', {
            configurable: true,
            value: true,
        });
        Object.defineProperty(document, 'pictureInPictureElement', {
            configurable: true,
            get: () => pipElement,
        });
        Object.defineProperty(document, 'exitPictureInPicture', {
            configurable: true,
            value: jest.fn(async () => {
                pipElement = null;
                video.dispatchEvent(new Event('leavepictureinpicture'));
            }),
        });
        const requestPictureInPicture = jest.fn(async () => {
            pipElement = video;
            video.dispatchEvent(new Event('enterpictureinpicture'));
            return {} as PictureInPictureWindow;
        });
        Object.defineProperty(video, 'requestPictureInPicture', {
            configurable: true,
            value: requestPictureInPicture,
        });
        Object.defineProperty(video, 'readyState', {
            configurable: true,
            value: 4,
        });

        await component.togglePictureInPicture();
        expect(requestPictureInPicture).toHaveBeenCalled();
        expect(component.pipActive()).toBe(true);

        await component.togglePictureInPicture();
        expect(component.pipActive()).toBe(false);
    });

    it('explains when no floating window is available', async () => {
        getUserMedia.mockResolvedValue(fakeStream().stream);
        create();
        await settle();
        fixture.detectChanges();
        Object.defineProperty(videoEl(), 'requestPictureInPicture', {
            configurable: true,
            value: undefined,
        });

        await component.togglePictureInPicture();
        expect(component.pipActive()).toBe(false);
        expect(component.noticeKey()).toBe('CAPTURE.PIP_UNSUPPORTED');
    });

    it('never shrinks the whole app when native PiP is refused', async () => {
        getUserMedia.mockResolvedValue(fakeStream().stream);
        create();
        await settle();
        fixture.detectChanges();
        const video = videoEl();
        Object.defineProperty(document, 'pictureInPictureEnabled', {
            configurable: true,
            value: true,
        });
        Object.defineProperty(document, 'pictureInPictureElement', {
            configurable: true,
            value: null,
        });
        Object.defineProperty(document, 'exitPictureInPicture', {
            configurable: true,
            value: jest.fn(async () => undefined),
        });
        Object.defineProperty(video, 'readyState', {
            configurable: true,
            value: 4,
        });
        const requestPictureInPicture = jest.fn(async () => {
            throw new Error('NotSupportedError');
        });
        Object.defineProperty(video, 'requestPictureInPicture', {
            configurable: true,
            value: requestPictureInPicture,
        });
        // The mini-window bridge exists (Electron) but external input must
        // float the video only, like the main player — never shrink 9PLAY.
        const togglePictureInPictureWindow = jest.fn(async () => ({
            active: true,
        }));
        Object.defineProperty(window, 'electron', {
            configurable: true,
            value: { togglePictureInPictureWindow },
        });

        try {
            await component.togglePictureInPicture();
        } finally {
            delete (window as { electron?: unknown }).electron;
        }

        expect(requestPictureInPicture).toHaveBeenCalledTimes(3);
        expect(togglePictureInPictureWindow).not.toHaveBeenCalled();
        expect(component.pipActive()).toBe(false);
        expect(component.noticeKey()).toBe('CAPTURE.PIP_UNSUPPORTED');
    });

    it('stops tracks and resets state on stop', async () => {
        const { stream, video, audio } = fakeStream();
        getUserMedia.mockResolvedValue(stream);
        create();
        await settle();
        component.stop();

        expect(video.stop).toHaveBeenCalled();
        expect(audio.stop).toHaveBeenCalled();
        expect(component.status()).toBe('idle');
        expect(component.running()).toBe(false);
    });
});
