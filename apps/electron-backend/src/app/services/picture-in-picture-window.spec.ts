import {
    isPictureInPictureWindowActive,
    togglePictureInPictureWindow,
    type PictureInPictureHostWindow,
} from './picture-in-picture-window';

function fakeWindow(initial: { maximized?: boolean; fullScreen?: boolean } = {}) {
    const state = {
        bounds: { x: 100, y: 50, width: 1400, height: 900 },
        maximized: initial.maximized ?? false,
        fullScreen: initial.fullScreen ?? false,
        alwaysOnTop: false,
        minimumSize: [900, 600] as [number, number],
    };
    const win: PictureInPictureHostWindow = {
        isDestroyed: jest.fn(() => false),
        isMaximized: jest.fn(() => state.maximized),
        isFullScreen: jest.fn(() => state.fullScreen),
        isAlwaysOnTop: jest.fn(() => state.alwaysOnTop),
        getBounds: jest.fn(() => ({ ...state.bounds })),
        getMinimumSize: jest.fn(() => state.minimumSize),
        unmaximize: jest.fn(() => {
            state.maximized = false;
        }),
        maximize: jest.fn(() => {
            state.maximized = true;
        }),
        setFullScreen: jest.fn((fullScreen: boolean) => {
            state.fullScreen = fullScreen;
        }),
        setMinimumSize: jest.fn((width: number, height: number) => {
            state.minimumSize = [width, height];
        }),
        setAlwaysOnTop: jest.fn((flag: boolean) => {
            state.alwaysOnTop = flag;
        }),
        setBounds: jest.fn((bounds) => {
            state.bounds = { ...bounds };
        }),
    };
    return { win, state };
}

const WORK_AREA = { x: 0, y: 0, width: 1920, height: 1040 };

describe('togglePictureInPictureWindow', () => {
    it('shrinks to a small always-on-top window in the bottom corner', () => {
        const { win, state } = fakeWindow();

        expect(togglePictureInPictureWindow(win, WORK_AREA)).toBe(true);
        expect(isPictureInPictureWindowActive(win)).toBe(true);
        expect(state.alwaysOnTop).toBe(true);
        expect(state.bounds).toEqual({
            x: 1920 - 480 - 16,
            y: 1040 - 320 - 16,
            width: 480,
            height: 320,
        });
        expect(state.minimumSize).toEqual([320, 200]);
    });

    it('restores the exact previous bounds, minimum size and stacking', () => {
        const { win, state } = fakeWindow();

        togglePictureInPictureWindow(win, WORK_AREA);
        expect(togglePictureInPictureWindow(win, WORK_AREA)).toBe(false);

        expect(isPictureInPictureWindowActive(win)).toBe(false);
        expect(state.alwaysOnTop).toBe(false);
        expect(state.bounds).toEqual({ x: 100, y: 50, width: 1400, height: 900 });
        expect(state.minimumSize).toEqual([900, 600]);
    });

    it('unmaximizes on entry and re-maximizes on exit', () => {
        const { win, state } = fakeWindow({ maximized: true });

        togglePictureInPictureWindow(win, WORK_AREA);
        expect(state.maximized).toBe(false);

        togglePictureInPictureWindow(win, WORK_AREA);
        expect(state.maximized).toBe(true);
    });

    it('leaves fullscreen first instead of shrinking out of it', () => {
        const { win, state } = fakeWindow({ fullScreen: true });

        expect(togglePictureInPictureWindow(win, WORK_AREA)).toBe(false);
        expect(state.fullScreen).toBe(false);
        expect(isPictureInPictureWindowActive(win)).toBe(false);
    });

    it('does nothing without a live window', () => {
        expect(togglePictureInPictureWindow(null, WORK_AREA)).toBe(false);
    });
});
