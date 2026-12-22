/**
 * Floating mini-window ("picture-in-picture") for players that have no
 * <video> element to hand to requestPictureInPicture — embedded MPV renders
 * into a native child window — and as the fallback when native video PiP is
 * refused. The app window itself shrinks to a small always-on-top player in
 * the bottom corner of the work area; toggling again restores the exact
 * bounds / maximized / always-on-top state it had before.
 */

export interface PictureInPictureWindowBounds {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** The slice of Electron.BrowserWindow the mini-window toggle drives. */
export interface PictureInPictureHostWindow {
    isDestroyed(): boolean;
    isMaximized(): boolean;
    isFullScreen(): boolean;
    isAlwaysOnTop(): boolean;
    getBounds(): PictureInPictureWindowBounds;
    getMinimumSize(): [number, number];
    unmaximize(): void;
    maximize(): void;
    setFullScreen(fullScreen: boolean): void;
    setMinimumSize(width: number, height: number): void;
    setAlwaysOnTop(flag: boolean, level?: string): void;
    setBounds(bounds: PictureInPictureWindowBounds): void;
}

export interface PictureInPictureWorkArea {
    x: number;
    y: number;
    width: number;
    height: number;
}

interface SavedWindowState {
    bounds: PictureInPictureWindowBounds;
    maximized: boolean;
    alwaysOnTop: boolean;
    minimumSize: [number, number];
}

export const PICTURE_IN_PICTURE_WIDTH = 480;
export const PICTURE_IN_PICTURE_HEIGHT = 320;
const PICTURE_IN_PICTURE_MARGIN = 16;
const PICTURE_IN_PICTURE_MIN_WIDTH = 320;
const PICTURE_IN_PICTURE_MIN_HEIGHT = 200;

const savedStates = new WeakMap<object, SavedWindowState>();

export function isPictureInPictureWindowActive(
    win: PictureInPictureHostWindow
): boolean {
    return savedStates.has(win);
}

/**
 * Toggle the mini-window. `workArea` is the display work area the window
 * currently sits on (main resolves it through Electron's `screen`).
 * Returns whether the mini-window is now active.
 */
export function togglePictureInPictureWindow(
    win: PictureInPictureHostWindow | null,
    workArea: PictureInPictureWorkArea | null
): boolean {
    if (!win || win.isDestroyed()) {
        return false;
    }

    const saved = savedStates.get(win);
    if (saved) {
        savedStates.delete(win);
        win.setAlwaysOnTop(saved.alwaysOnTop);
        win.setMinimumSize(saved.minimumSize[0], saved.minimumSize[1]);
        win.setBounds(saved.bounds);
        if (saved.maximized) {
            win.maximize();
        }
        return false;
    }

    // Fullscreen has no corner to shrink into; leave it first and let the
    // next press enter the mini-window from the restored window.
    if (win.isFullScreen()) {
        win.setFullScreen(false);
        return false;
    }

    savedStates.set(win, {
        bounds: win.getBounds(),
        maximized: win.isMaximized(),
        alwaysOnTop: win.isAlwaysOnTop(),
        minimumSize: win.getMinimumSize(),
    });
    if (win.isMaximized()) {
        win.unmaximize();
    }
    win.setMinimumSize(
        PICTURE_IN_PICTURE_MIN_WIDTH,
        PICTURE_IN_PICTURE_MIN_HEIGHT
    );
    win.setAlwaysOnTop(true, 'floating');

    const width = Math.min(
        PICTURE_IN_PICTURE_WIDTH,
        Math.max(
            PICTURE_IN_PICTURE_MIN_WIDTH,
            (workArea?.width ?? PICTURE_IN_PICTURE_WIDTH) -
                PICTURE_IN_PICTURE_MARGIN * 2
        )
    );
    const height = Math.round(
        (width * PICTURE_IN_PICTURE_HEIGHT) / PICTURE_IN_PICTURE_WIDTH
    );
    const bounds = win.getBounds();
    win.setBounds({
        x: workArea
            ? workArea.x + workArea.width - width - PICTURE_IN_PICTURE_MARGIN
            : bounds.x,
        y: workArea
            ? workArea.y + workArea.height - height - PICTURE_IN_PICTURE_MARGIN
            : bounds.y,
        width,
        height,
    });
    return true;
}
