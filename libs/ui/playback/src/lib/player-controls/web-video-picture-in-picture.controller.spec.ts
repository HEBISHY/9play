import {
    PICTURE_IN_PICTURE_REQUEST_TIMEOUT_MS,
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
});
