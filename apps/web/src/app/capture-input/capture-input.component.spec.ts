import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { CaptureInputComponent } from './capture-input.component';

function fakeTrack(kind: string, deviceId: string) {
    return {
        kind,
        label: kind === 'video' ? 'USB Capture' : 'USB Audio',
        stop: jest.fn(),
        getSettings: () => ({ deviceId, frameRate: 30 }),
        onended: null,
        onmute: null,
        onunmute: null,
    };
}

function fakeStream() {
    const video = fakeTrack('video', 'cam-1');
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

describe('CaptureInputComponent', () => {
    let fixture: ComponentFixture<CaptureInputComponent>;
    let component: CaptureInputComponent;
    let getUserMedia: jest.Mock;

    const create = () => {
        fixture = TestBed.createComponent(CaptureInputComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    };

    beforeEach(async () => {
        localStorage.clear();
        getUserMedia = jest.fn();
        Object.defineProperty(navigator, 'mediaDevices', {
            configurable: true,
            value: {
                getUserMedia,
                enumerateDevices: jest.fn(async () => [
                    {
                        kind: 'videoinput',
                        deviceId: 'cam-1',
                        label: 'USB Capture',
                    },
                    {
                        kind: 'audioinput',
                        deviceId: 'mic-1',
                        label: 'USB Audio',
                    },
                ]),
                addEventListener: jest.fn(),
                removeEventListener: jest.fn(),
            },
        });
        jest.spyOn(HTMLVideoElement.prototype, 'play').mockResolvedValue(
            undefined
        );
        await TestBed.configureTestingModule({
            imports: [CaptureInputComponent, TranslateModule.forRoot()],
        }).compileComponents();
    });

    afterEach(() => {
        fixture?.destroy();
        jest.restoreAllMocks();
        jest.useRealTimers();
    });

    it('starts live, lists devices and remembers the active ones', async () => {
        const { stream } = fakeStream();
        getUserMedia.mockResolvedValue(stream);
        create();
        await component.start();
        fixture.detectChanges();

        expect(component.status()).toBe('live');
        expect(component.hasAudio()).toBe(true);
        expect(component.fps()).toBe(30);
        expect(component.videoDevices()[0].label).toBe('USB Capture');
        expect(localStorage.getItem('9play.capture.videoDeviceId')).toBe(
            'cam-1'
        );
        expect(localStorage.getItem('9play.capture.videoDeviceLabel')).toBe(
            'USB Capture'
        );
        expect(
            fixture.nativeElement.querySelector('.capture__status--live')
        ).not.toBeNull();
    });

    it('retries with defaults when the saved device is gone', async () => {
        localStorage.setItem('9play.capture.videoDeviceId', 'stale-id');
        const { stream } = fakeStream();
        getUserMedia
            .mockRejectedValueOnce(
                Object.assign(new Error('gone'), { name: 'NotFoundError' })
            )
            .mockResolvedValueOnce(stream);
        create();
        await component.start();

        expect(getUserMedia).toHaveBeenCalledTimes(2);
        expect(component.status()).toBe('live');
    });

    it('restores the last device by name when its id changed', async () => {
        localStorage.setItem('9play.capture.videoDeviceId', 'old-id');
        localStorage.setItem('9play.capture.videoDeviceLabel', 'USB Capture');
        localStorage.setItem('9play.capture.audioDeviceId', 'old-audio');
        localStorage.setItem('9play.capture.audioDeviceLabel', 'USB Audio');
        create();
        // Shown by name immediately, not "Default device".
        expect(component.videoOptions()[0].label).toBe('USB Capture');
        await component.refreshDevices();
        expect(component.videoDeviceId()).toBe('cam-1');
        expect(component.audioDeviceId()).toBe('mic-1');
        expect(localStorage.getItem('9play.capture.videoDeviceId')).toBe(
            'cam-1'
        );
        expect(localStorage.getItem('9play.capture.videoDeviceLabel')).toBe(
            'USB Capture'
        );
    });

    it('does not retry a permission denial and explains it', async () => {
        getUserMedia.mockRejectedValue(
            Object.assign(new Error('denied'), { name: 'NotAllowedError' })
        );
        create();
        await component.start();

        expect(getUserMedia).toHaveBeenCalledTimes(1);
        expect(component.status()).toBe('idle');
        expect(component.errorKey()).toBe('CAPTURE.ERROR_PERMISSION');
    });

    it('persists volume/mute and answers keyboard shortcuts', async () => {
        const { stream } = fakeStream();
        getUserMedia.mockResolvedValue(stream);
        create();
        await component.start();

        component.setVolume(0.4);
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

    it('auto-hides controls while live and shows them again on poke', async () => {
        jest.useFakeTimers();
        const { stream } = fakeStream();
        getUserMedia.mockResolvedValue(stream);
        create();
        await component.start();

        expect(component.controlsVisible()).toBe(true);
        jest.advanceTimersByTime(3100);
        expect(component.controlsVisible()).toBe(false);
        component.pokeControls();
        expect(component.controlsVisible()).toBe(true);
    });

    it('stops tracks and resets state on stop', async () => {
        const { stream, video, audio } = fakeStream();
        getUserMedia.mockResolvedValue(stream);
        create();
        await component.start();
        component.stop();

        expect(video.stop).toHaveBeenCalled();
        expect(audio.stop).toHaveBeenCalled();
        expect(component.status()).toBe('idle');
        expect(component.running()).toBe(false);
    });
});
