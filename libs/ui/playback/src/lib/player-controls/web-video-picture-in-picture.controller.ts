import { exitOwnedPictureInPicture } from './web-video-picture-in-picture-lifecycle';
import {
    pictureInPictureWindowActive,
    pictureInPictureWindowAvailable,
    togglePictureInPictureWindow,
} from './picture-in-picture-window';

const HAVE_METADATA = 1;
/**
 * A native PiP request that neither resolves nor rejects (refused silently
 * by some Windows/Electron setups) must not wedge the button disabled
 * forever: after this long the operation is treated as failed and the
 * floating mini-window fallback takes over.
 */
export const PICTURE_IN_PICTURE_REQUEST_TIMEOUT_MS = 4000;
/** Pause between native PiP retries when the mini-window is disallowed. */
export const PICTURE_IN_PICTURE_RETRY_DELAY_MS = 300;
/**
 * How long a native-only player waits for metadata (e.g. a capture device
 * whose signal has not locked yet) before giving up on entering PiP.
 */
export const PICTURE_IN_PICTURE_METADATA_WAIT_MS = 2000;
const PICTURE_IN_PICTURE_ACTION = {
    ENTER: 'enter',
    EXIT: 'exit',
} as const;

type PictureInPictureAction =
    (typeof PICTURE_IN_PICTURE_ACTION)[keyof typeof PICTURE_IN_PICTURE_ACTION];

interface PictureInPictureOperation {
    readonly action: PictureInPictureAction;
    readonly generation: number;
    readonly video: HTMLVideoElement;
}

export interface WebVideoPictureInPictureBinding {
    readonly generation: number;
    readonly video: HTMLVideoElement | null;
}

export interface WebVideoPictureInPictureSnapshot {
    readonly active: boolean;
    readonly canExit: boolean;
    readonly canRequest: boolean;
    readonly canToggle: boolean;
    readonly supported: boolean;
}

const EMPTY_PICTURE_IN_PICTURE_SNAPSHOT: WebVideoPictureInPictureSnapshot = {
    active: false,
    canExit: false,
    canRequest: false,
    canToggle: false,
    supported: false,
};

/** Floating mini-window fallback (Electron); injectable for tests. */
export interface PictureInPictureWindowFallback {
    available(): boolean;
    active(): boolean;
    toggle(): Promise<boolean>;
}

export interface WebVideoPictureInPictureOptions {
    /**
     * Allow the floating mini-window fallback, which shrinks the whole app
     * window. Players whose picture is the point (the external-input /
     * capture player) set this to false: their PiP must float the video
     * only, exactly like the main player, and never shrink the app. An
     * already-active mini-window can still be exited either way.
     */
    readonly allowWindowFallback?: boolean;
    /**
     * Native enter attempts before giving up. A getUserMedia video can be
     * refused transiently (signal still locking, device busy), so
     * native-only players retry instead of falling back. A request that
     * times out is never retried: user activation is long gone by then.
     */
    readonly nativeEnterAttempts?: number;
}

const DEFAULT_FALLBACK: PictureInPictureWindowFallback = {
    available: pictureInPictureWindowAvailable,
    active: pictureInPictureWindowActive,
    toggle: togglePictureInPictureWindow,
};

export class WebVideoPictureInPictureController {
    private operation: PictureInPictureOperation | null = null;
    /**
     * Native-only enter (metadata wait / retries) in flight between
     * attempts. A token, not a flag: a stale enter finishing after a
     * rebind must not clear the replacement's guard. The fallback path
     * never sets it, so its synchronous settle/recovery is unchanged.
     */
    private entering: object | null = null;

    constructor(
        private readonly readBinding: () => WebVideoPictureInPictureBinding,
        private readonly refresh: () => void,
        private readonly fallback: PictureInPictureWindowFallback = DEFAULT_FALLBACK,
        private readonly readOptions: () => WebVideoPictureInPictureOptions = () => ({})
    ) {}

    release(previousVideo: HTMLVideoElement | null): void {
        this.operation = null;
        this.entering = null;
        if (previousVideo) {
            exitOwnedPictureInPicture(previousVideo);
        }
    }

    snapshot(): WebVideoPictureInPictureSnapshot {
        const video = this.readBinding().video;
        if (!video) {
            return EMPTY_PICTURE_IN_PICTURE_SNAPSHOT;
        }

        return this.readSnapshot(video);
    }

    /**
     * Toggle PiP. Native video PiP first; when it is unsupported, refused,
     * or never answers, the floating mini-window takes over so the button
     * always does something visible on desktop — unless the player
     * disallows that fallback (external input), in which case native PiP
     * is retried and the app window is never shrunk. Resolves to whether
     * PiP (either kind) is active afterwards, so callers can surface a
     * message instead of failing silently.
     */
    async toggle(): Promise<boolean> {
        const binding = this.readBinding();
        const video = binding.video;
        if (!video || this.operation || this.entering) {
            return this.snapshot().active;
        }

        if (this.fallback.active()) {
            // Exiting an already-shrunk mini-window restores the app; it
            // is allowed even for native-only players.
            const active = await this.fallback.toggle();
            this.refresh();
            return active;
        }

        const options = this.readOptions();
        const allowWindowFallback = options.allowWindowFallback !== false;
        const snapshot = this.readSnapshot(video);
        if (snapshot.active && snapshot.canExit) {
            const exited = await this.startOperation(
                PICTURE_IN_PICTURE_ACTION.EXIT,
                binding,
                () => video.ownerDocument.exitPictureInPicture()
            );
            return exited.active;
        }
        if (!snapshot.canRequest) {
            return allowWindowFallback
                ? this.enterFallback()
                : this.enterFailed();
        }
        return this.enterNative(binding, options, allowWindowFallback);
    }

    private async enterNative(
        binding: WebVideoPictureInPictureBinding,
        options: WebVideoPictureInPictureOptions,
        allowWindowFallback: boolean
    ): Promise<boolean> {
        const video = binding.video;
        if (!video) {
            return false;
        }
        const entering = allowWindowFallback ? null : {};
        this.entering = entering;
        this.refresh();
        try {
            if (video.readyState < HAVE_METADATA) {
                if (allowWindowFallback) {
                    return await this.enterFallback();
                }
                // A capture signal may still be locking: wait briefly for
                // metadata instead of refusing (or shrinking the app).
                await this.waitForMetadata(video);
                const current = this.readBinding();
                if (
                    current.generation !== binding.generation ||
                    current.video !== video ||
                    video.readyState < HAVE_METADATA
                ) {
                    return this.enterFailed();
                }
            }
            const attempts = Math.max(1, options.nativeEnterAttempts ?? 1);
            for (let attempt = 1; attempt <= attempts; attempt++) {
                const entered = await this.startOperation(
                    PICTURE_IN_PICTURE_ACTION.ENTER,
                    binding,
                    () => video.requestPictureInPicture()
                );
                if (entered.active) {
                    return true;
                }
                if (entered.timedOut || attempt === attempts) {
                    break;
                }
                await this.delay(PICTURE_IN_PICTURE_RETRY_DELAY_MS);
                const current = this.readBinding();
                if (
                    current.generation !== binding.generation ||
                    current.video !== video
                ) {
                    return this.snapshot().active;
                }
            }
            return allowWindowFallback
                ? await this.enterFallback()
                : this.enterFailed();
        } finally {
            if (this.entering === entering) {
                this.entering = null;
            }
            this.refresh();
        }
    }

    private enterFailed(): boolean {
        this.refresh();
        return false;
    }

    private waitForMetadata(video: HTMLVideoElement): Promise<void> {
        return new Promise<void>((resolve) => {
            const done = () => {
                window.clearTimeout(timeoutId);
                video.removeEventListener('loadedmetadata', done);
                video.removeEventListener('canplay', done);
                resolve();
            };
            const timeoutId = window.setTimeout(
                done,
                PICTURE_IN_PICTURE_METADATA_WAIT_MS
            );
            video.addEventListener('loadedmetadata', done);
            video.addEventListener('canplay', done);
        });
    }

    private delay(ms: number): Promise<void> {
        return new Promise<void>((resolve) => window.setTimeout(resolve, ms));
    }

    private async enterFallback(): Promise<boolean> {
        if (!this.fallback.available()) {
            this.refresh();
            return false;
        }
        const active = await this.fallback.toggle();
        this.refresh();
        return active;
    }

    private readSnapshot(
        video: HTMLVideoElement
    ): WebVideoPictureInPictureSnapshot {
        try {
            const ownerDocument = video.ownerDocument;
            const nativeActive =
                ownerDocument.pictureInPictureElement === video;
            const fallbackActive = this.fallback.active();
            const active = nativeActive || fallbackActive;
            const canExit =
                typeof ownerDocument.exitPictureInPicture === 'function';
            const canRequest =
                ownerDocument.pictureInPictureEnabled === true &&
                typeof video.requestPictureInPicture === 'function' &&
                canExit &&
                video.disablePictureInPicture !== true;
            const allowWindowFallback =
                this.readOptions().allowWindowFallback !== false;
            const fallbackAvailable =
                allowWindowFallback && this.fallback.available();
            return {
                active,
                canExit,
                canRequest,
                canToggle:
                    this.operation === null &&
                    this.entering === null &&
                    (fallbackActive ||
                        (nativeActive && canExit) ||
                        (canRequest &&
                            (video.readyState >= HAVE_METADATA ||
                                // Native-only players wait for metadata on
                                // click instead of shrinking the app window.
                                !allowWindowFallback)) ||
                        fallbackAvailable),
                supported:
                    canRequest ||
                    (nativeActive && canExit) ||
                    fallbackActive ||
                    fallbackAvailable,
            };
        } catch {
            return EMPTY_PICTURE_IN_PICTURE_SNAPSHOT;
        }
    }

    private startOperation(
        action: PictureInPictureAction,
        binding: WebVideoPictureInPictureBinding,
        invoke: () => Promise<unknown>
    ): Promise<{ active: boolean; timedOut: boolean }> {
        const video = binding.video;
        if (!video) {
            return Promise.resolve({ active: false, timedOut: false });
        }
        const operation: PictureInPictureOperation = {
            action,
            generation: binding.generation,
            video,
        };
        this.operation = operation;
        this.refresh();

        return new Promise((resolve) => {
            let settled = false;
            const settle = (succeeded: boolean, timedOut = false) => {
                if (settled) {
                    // Late native entry after a timeout/fallback: close it
                    // so the two PiP surfaces never stack.
                    if (
                        succeeded &&
                        action === PICTURE_IN_PICTURE_ACTION.ENTER
                    ) {
                        exitOwnedPictureInPicture(video);
                    }
                    return;
                }
                settled = true;
                window.clearTimeout(timeoutId);
                this.settleOperation(operation, succeeded);
                resolve({
                    active:
                        action === PICTURE_IN_PICTURE_ACTION.ENTER
                            ? succeeded
                            : !succeeded,
                    timedOut,
                });
            };
            const timeoutId = window.setTimeout(
                () => settle(false, true),
                PICTURE_IN_PICTURE_REQUEST_TIMEOUT_MS
            );
            let result: Promise<unknown>;
            try {
                result = invoke();
            } catch {
                settle(false);
                return;
            }
            void Promise.resolve(result).then(
                () => settle(true),
                () => settle(false)
            );
        });
    }

    private settleOperation(
        operation: PictureInPictureOperation,
        succeeded: boolean
    ): void {
        const binding = this.readBinding();
        const isCurrent =
            this.operation === operation &&
            binding.generation === operation.generation &&
            binding.video === operation.video;
        if (isCurrent) {
            this.operation = null;
            this.refresh();
            return;
        }
        if (succeeded && operation.action === PICTURE_IN_PICTURE_ACTION.ENTER) {
            exitOwnedPictureInPicture(operation.video);
        }
    }
}
