import {
    PICTURE_IN_PICTURE_METADATA_WAIT_MS,
    PICTURE_IN_PICTURE_REQUEST_TIMEOUT_MS,
    PICTURE_IN_PICTURE_RETRY_DELAY_MS,
    WebVideoPictureInPictureController,
    type PictureInPictureWindowFallback,
} from './web-video-picture-in-picture.controller';

describe('WebVideoPictureInPictureController fallback', () => {
    let video: HTMLVideoElement;
    let fallback: jest.Mocked<PictureInPictureWindowFallback>;
    let fallbackActive: boolean;
    let refresh: jest.Mock;
    let controller: WebVideoPictureInPictureController;

    const installVideo = (
        request: (() => Promise<PictureInPictureWindow>) | null
    ) => {
        video = document.createElement('video');
        Object.defineProperty(video, 'readyState', {
            configurable: true,
            value: 4,
        });
        Object.defineProperty(video, 'requestPictureInPicture', {
            configurable: true,
            value: request ?? undefined,
        });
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
    };

    beforeEach(() => {
        fallbackActive = false;
        fallback = {
            available: jest.fn(() => true),
            active: jest.fn(() => fallbackActive),
            toggle: jest.fn(async () => {
                fallbackActive = !fallbackActive;
                return fallbackActive;
            }),
        };
        refresh = jest.fn();
        controller = new WebVideoPictureInPictureController(
            () => ({ generation: 1, video }),
            refresh,
            fallback
        );
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('falls back to the floating mini-window when native PiP is refused', async () => {
        installVideo(async () => {
            throw new Error('NotSupportedError');
        });

        await expect(controller.toggle()).resolves.toBe(true);
        expect(fallback.toggle).toHaveBeenCalledTimes(1);
        expect(controller.snapshot().active).toBe(true);

        // Toggling again exits the mini-window, not native PiP.
        await expect(controller.toggle()).resolves.toBe(false);
        expect(controller.snapshot().active).toBe(false);
    });

    it('uses the mini-window directly when native PiP is unsupported', async () => {
        installVideo(null);

        expect(controller.snapshot().supported).toBe(true);
        await expect(controller.toggle()).resolves.toBe(true);
        expect(fallback.toggle).toHaveBeenCalledTimes(1);
    });

    it('does not wedge disabled when the native request never answers', async () => {
        jest.useFakeTimers();
        installVideo(() => new Promise<PictureInPictureWindow>(() => undefined));

        const toggling = controller.toggle();
        expect(controller.snapshot().canToggle).toBe(false);

        jest.advanceTimersByTime(PICTURE_IN_PICTURE_REQUEST_TIMEOUT_MS);
        await expect(toggling).resolves.toBe(true);
        expect(fallback.toggle).toHaveBeenCalledTimes(1);
        expect(controller.snapshot().canToggle).toBe(true);
    });

    it('reports failure instead of silence when nothing can float', async () => {
        fallback.available.mockReturnValue(false);
        installVideo(async () => {
            throw new Error('NotSupportedError');
        });

        await expect(controller.toggle()).resolves.toBe(false);
        expect(fallback.toggle).not.toHaveBeenCalled();
    });

    describe('native-only players (external input)', () => {
        const nativeOnly = () =>
            new WebVideoPictureInPictureController(
                () => ({ generation: 1, video }),
                refresh,
                fallback,
                () => ({
                    allowWindowFallback: false,
                    nativeEnterAttempts: 3,
                })
            );

        it('retries native PiP and never shrinks the app window', async () => {
            jest.useFakeTimers();
            let attempts = 0;
            installVideo(async () => {
                attempts += 1;
                if (attempts < 3) {
                    throw new Error('InvalidStateError');
                }
                return {} as PictureInPictureWindow;
            });
            const subject = nativeOnly();

            const toggling = subject.toggle();
            await jest.advanceTimersByTimeAsync(
                PICTURE_IN_PICTURE_RETRY_DELAY_MS * 2
            );

            await expect(toggling).resolves.toBe(true);
            expect(attempts).toBe(3);
            expect(fallback.toggle).not.toHaveBeenCalled();
        });

        it('reports failure after the retries instead of using the mini-window', async () => {
            jest.useFakeTimers();
            const request = jest.fn(async () => {
                throw new Error('NotSupportedError');
            });
            installVideo(request);
            const subject = nativeOnly();

            const toggling = subject.toggle();
            await jest.advanceTimersByTimeAsync(
                PICTURE_IN_PICTURE_RETRY_DELAY_MS * 2
            );

            await expect(toggling).resolves.toBe(false);
            expect(request).toHaveBeenCalledTimes(3);
            expect(fallback.toggle).not.toHaveBeenCalled();
            expect(subject.snapshot().canToggle).toBe(true);
        });

        it('does not retry a native request that never answers', async () => {
            jest.useFakeTimers();
            const request = jest.fn(
                () => new Promise<PictureInPictureWindow>(() => undefined)
            );
            installVideo(request);
            const subject = nativeOnly();

            const toggling = subject.toggle();
            await jest.advanceTimersByTimeAsync(
                PICTURE_IN_PICTURE_REQUEST_TIMEOUT_MS
            );

            await expect(toggling).resolves.toBe(false);
            expect(request).toHaveBeenCalledTimes(1);
            expect(fallback.toggle).not.toHaveBeenCalled();
        });

        it('waits for capture metadata instead of refusing or shrinking', async () => {
            jest.useFakeTimers();
            const request = jest.fn(async () => ({}) as PictureInPictureWindow);
            installVideo(request);
            Object.defineProperty(video, 'readyState', {
                configurable: true,
                value: 0,
            });
            const subject = nativeOnly();
            expect(subject.snapshot().canToggle).toBe(true);

            const toggling = subject.toggle();
            expect(request).not.toHaveBeenCalled();
            Object.defineProperty(video, 'readyState', {
                configurable: true,
                value: 4,
            });
            video.dispatchEvent(new Event('loadedmetadata'));

            await expect(toggling).resolves.toBe(true);
            expect(request).toHaveBeenCalledTimes(1);
            expect(fallback.toggle).not.toHaveBeenCalled();
        });

        it('gives up when metadata never arrives', async () => {
            jest.useFakeTimers();
            const request = jest.fn(async () => ({}) as PictureInPictureWindow);
            installVideo(request);
            Object.defineProperty(video, 'readyState', {
                configurable: true,
                value: 0,
            });
            const subject = nativeOnly();

            const toggling = subject.toggle();
            await jest.advanceTimersByTimeAsync(
                PICTURE_IN_PICTURE_METADATA_WAIT_MS
            );

            await expect(toggling).resolves.toBe(false);
            expect(request).not.toHaveBeenCalled();
            expect(fallback.toggle).not.toHaveBeenCalled();
        });

        it('is unsupported when native PiP is, even if the mini-window exists', async () => {
            installVideo(null);
            const subject = nativeOnly();

            expect(subject.snapshot().supported).toBe(false);
            expect(subject.snapshot().canToggle).toBe(false);
            await expect(subject.toggle()).resolves.toBe(false);
            expect(fallback.toggle).not.toHaveBeenCalled();
        });

        it('still exits an already-active mini-window', async () => {
            fallbackActive = true;
            installVideo(async () => ({}) as PictureInPictureWindow);
            const subject = nativeOnly();

            await expect(subject.toggle()).resolves.toBe(false);
            expect(fallback.toggle).toHaveBeenCalledTimes(1);
        });
    });
});
