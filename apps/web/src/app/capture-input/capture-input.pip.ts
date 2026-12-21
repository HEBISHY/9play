interface DocumentPictureInPicture {
    requestWindow(options?: {
        width?: number;
        height?: number;
    }): Promise<Window>;
}

type PipVideo = HTMLVideoElement & {
    requestPictureInPicture?: () => Promise<unknown>;
    disablePictureInPicture?: boolean;
};

/**
 * Floating window for the capture picture. Prefers Document
 * Picture-in-Picture (the real <video> moves into an always-on-top
 * window, sound and stream untouched), falls back to the classic
 * video PiP, and reports a message key when neither is available.
 */
export class CapturePictureInPicture {
    private pipWindow: Window | null = null;
    private video: PipVideo | null = null;
    private stage: HTMLElement | null = null;

    constructor(
        private readonly onActive: (active: boolean) => void,
        private readonly onError: (key: string) => void
    ) {}

    get active(): boolean {
        return (
            this.pipWindow !== null ||
            (this.video !== null &&
                document.pictureInPictureElement === this.video)
        );
    }

    async toggle(video: HTMLVideoElement, stage: HTMLElement): Promise<void> {
        this.video = video as PipVideo;
        this.stage = stage;
        if (this.pipWindow) {
            this.pipWindow.close();
            return;
        }
        if (document.pictureInPictureElement) {
            try {
                await document.exitPictureInPicture();
            } catch {
                this.onError('CAPTURE.PIP_ERROR');
            }
            this.onActive(false);
            return;
        }
        if (await this.openDocumentWindow()) return;
        await this.openVideoWindow();
    }

    /** Restore the video and close any floating window (stop/destroy). */
    close(): void {
        if (this.pipWindow) this.pipWindow.close();
        else if (this.video && document.pictureInPictureElement === this.video)
            void document.exitPictureInPicture().catch(() => undefined);
        this.restoreVideo();
        this.onActive(false);
    }

    private async openDocumentWindow(): Promise<boolean> {
        const docPip = (
            window as { documentPictureInPicture?: DocumentPictureInPicture }
        ).documentPictureInPicture;
        if (!docPip?.requestWindow || !this.video || !this.stage) return false;
        try {
            const pipWindow = await docPip.requestWindow({
                width: 640,
                height: 360,
            });
            this.pipWindow = pipWindow;
            pipWindow.document.title = document.title;
            const body = pipWindow.document.body;
            body.style.margin = '0';
            body.style.background = '#000';
            body.style.height = '100vh';
            this.video.style.width = '100%';
            this.video.style.height = '100%';
            body.append(this.video);
            pipWindow.addEventListener(
                'pagehide',
                () => {
                    this.pipWindow = null;
                    this.restoreVideo();
                    this.onActive(false);
                },
                { once: true }
            );
            this.onActive(true);
            return true;
        } catch {
            // Not allowed here (no gesture, unsupported): try video PiP.
            this.pipWindow = null;
            return false;
        }
    }

    private async openVideoWindow(): Promise<void> {
        const video = this.video;
        if (
            !video?.requestPictureInPicture ||
            video.disablePictureInPicture ||
            document.pictureInPictureEnabled === false
        ) {
            this.onError('CAPTURE.PIP_UNSUPPORTED');
            return;
        }
        try {
            await video.requestPictureInPicture();
            this.onActive(true);
        } catch {
            this.onError('CAPTURE.PIP_ERROR');
        }
    }

    private restoreVideo(): void {
        if (!this.video || !this.stage) return;
        this.video.style.removeProperty('width');
        this.video.style.removeProperty('height');
        if (this.video.parentNode !== this.stage)
            this.stage.insertBefore(this.video, this.stage.firstChild);
    }
}
