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

const DEFAULT_FALLBACK: PictureInPictureWindowFallback = {
    available: pictureInPictureWindowAvailable,
    active: pictureInPictureWindowActive,
    toggle: togglePictureInPictureWindow,
};

export class WebVideoPictureInPictureController {
    private operation: PictureInPictureOperation | null = null;

    constructor(
        private readonly readBinding: () => WebVideoPictureInPictureBinding,
        private readonly refresh: () => void,
        private readonly fallback: PictureInPictureWindowFallback = DEFAULT_FALLBACK
    ) {}

    release(previousVideo: HTMLVideoElement | null): void {
        this.operation = null;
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
     * always does something visible on desktop. Resolves to whether PiP
     * (either kind) is active afterwards, so callers can surface a message
     * instead of failing silently.
     */
    async toggle(): Promise<boolean> {
        const binding = this.readBinding();
        const video = binding.video;
        if (!video || this.operation) {
            return this.snapshot().active;
        }

        if (this.fallback.active()) {
            const active = await this.fallback.toggle();
            this.refresh();
            return active;
        }

        const snapshot = this.readSnapshot(video);
        if (snapshot.active && snapshot.canExit) {
            return this.startOperation(
                PICTURE_IN_PICTURE_ACTION.EXIT,
                binding,
                () => video.ownerDocument.exitPictureInPicture()
            );
        }
        if (snapshot.canRequest && video.readyState >= HAVE_METADATA) {
            const entered = await this.startOperation(
                PICTURE_IN_PICTURE_ACTION.ENTER,
                binding,
                () => video.requestPictureInPicture()
            );
            if (entered) {
                return true;
            }
            return this.enterFallback();
        }
        return this.enterFallback();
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
            const fallbackAvailable = this.fallback.available();
            return {
                active,
                canExit,
                canRequest,
                canToggle:
                    this.operation === null &&
                    (fallbackActive ||
                        (nativeActive && canExit) ||
                        (canRequest && video.readyState >= HAVE_METADATA) ||
                        fallbackAvailable),
                supported:
                    canRequest ||
                    (nativeActive && canExit) ||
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
    ): Promise<boolean> {
        const video = binding.video;
        if (!video) {
            return Promise.resolve(false);
        }
        const operation: PictureInPictureOperation = {
            action,
            generation: binding.generation,
            video,
        };
        this.operation = operation;
        this.refresh();

        return new Promise<boolean>((resolve) => {
            let settled = false;
            const settle = (succeeded: boolean) => {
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
                resolve(
                    action === PICTURE_IN_PICTURE_ACTION.ENTER
                        ? succeeded
                        : !succeeded
                );
            };
            const timeoutId = window.setTimeout(
                () => settle(false),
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
