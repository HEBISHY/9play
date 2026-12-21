import {
    CaptureQuality,
    captureFileName,
    downloadBlob,
    isRetryableCaptureError,
    pickRecordingMimeType,
    qualityConstraints,
    recordingExtension,
} from './capture-input.utils';

/**
 * Open the capture device, degrading gracefully: exact saved devices
 * first, then system defaults (stale/unplugged saved id), then
 * video-only (busy/missing audio) so the picture still appears.
 * Permission denials are never retried.
 */
export async function acquireCaptureStream(
    videoDeviceId: string,
    audioDeviceId: string,
    quality: CaptureQuality
): Promise<{ stream: MediaStream; audioMissing: boolean }> {
    if (!navigator.mediaDevices?.getUserMedia)
        throw Object.assign(new Error('mediaDevices unavailable'), {
            name: 'NotFoundError',
        });
    const attempts = [
        { videoId: videoDeviceId, audioId: audioDeviceId, audio: true },
        ...(videoDeviceId || audioDeviceId
            ? [{ videoId: '', audioId: '', audio: true }]
            : []),
        { videoId: '', audioId: '', audio: false },
    ];
    let lastError: unknown = null;
    for (const [index, attempt] of attempts.entries()) {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: {
                    ...(attempt.videoId
                        ? { deviceId: { exact: attempt.videoId } }
                        : {}),
                    ...qualityConstraints(quality),
                },
                audio: attempt.audio
                    ? {
                          ...(attempt.audioId
                              ? { deviceId: { exact: attempt.audioId } }
                              : {}),
                          echoCancellation: false,
                          noiseSuppression: false,
                          autoGainControl: false,
                      }
                    : false,
            });
            return { stream, audioMissing: !attempt.audio };
        } catch (error) {
            lastError = error;
            if (
                !isRetryableCaptureError(error) ||
                index === attempts.length - 1
            )
                throw error;
        }
    }
    throw lastError;
}

/** Live fps (requestVideoFrameCallback) and audio level (analyser). */
export class CaptureMonitor {
    private audioContext: AudioContext | null = null;
    private levelTimer: ReturnType<typeof setInterval> | null = null;
    private frameCallbackId: number | null = null;
    private video: HTMLVideoElement | null = null;
    private active = false;

    constructor(
        private readonly onFps: (fps: number | null) => void,
        private readonly onLevel: (level: number) => void
    ) {}

    start(stream: MediaStream, video: HTMLVideoElement): void {
        this.stop();
        this.active = true;
        this.video = video;
        this.watchFrames(stream, video);
        this.watchAudioLevel(stream);
    }

    stop(): void {
        this.active = false;
        if (this.levelTimer) clearInterval(this.levelTimer);
        this.levelTimer = null;
        void this.audioContext?.close().catch(() => undefined);
        this.audioContext = null;
        this.onLevel(0);
        const el = this.video as
            | (HTMLVideoElement & {
                  cancelVideoFrameCallback?: (id: number) => void;
              })
            | null;
        if (this.frameCallbackId !== null)
            el?.cancelVideoFrameCallback?.(this.frameCallbackId);
        this.frameCallbackId = null;
        this.video = null;
    }

    private watchFrames(stream: MediaStream, video: HTMLVideoElement): void {
        const el = video as HTMLVideoElement & {
            requestVideoFrameCallback?: (cb: (now: number) => void) => number;
        };
        if (!el.requestVideoFrameCallback) {
            const rate = stream.getVideoTracks()[0]?.getSettings().frameRate;
            this.onFps(rate ? Math.round(rate) : null);
            return;
        }
        let frames = 0;
        let windowStart = performance.now();
        const tick = (now: number) => {
            frames++;
            if (now - windowStart >= 1000) {
                this.onFps(Math.round((frames * 1000) / (now - windowStart)));
                frames = 0;
                windowStart = now;
            }
            if (this.active)
                this.frameCallbackId =
                    el.requestVideoFrameCallback?.(tick) ?? null;
        };
        this.frameCallbackId = el.requestVideoFrameCallback(tick);
    }

    private watchAudioLevel(stream: MediaStream): void {
        if (stream.getAudioTracks().length === 0) return;
        try {
            this.audioContext = new AudioContext();
            const analyser = this.audioContext.createAnalyser();
            analyser.fftSize = 512;
            this.audioContext.createMediaStreamSource(stream).connect(analyser);
            const samples = new Uint8Array(analyser.fftSize);
            this.levelTimer = setInterval(() => {
                analyser.getByteTimeDomainData(samples);
                let sum = 0;
                for (const sample of samples) {
                    const centred = (sample - 128) / 128;
                    sum += centred * centred;
                }
                this.onLevel(Math.min(1, Math.sqrt(sum / samples.length) * 3));
            }, 120);
        } catch {
            this.onLevel(0);
        }
    }
}

/** Local-only recording: chunks stay in memory, file downloads on stop. */
export class CaptureRecorder {
    private recorder: MediaRecorder | null = null;
    private chunks: Blob[] = [];
    private timer: ReturnType<typeof setInterval> | null = null;

    constructor(
        private readonly onSeconds: (seconds: number) => void,
        private readonly onSaved: () => void
    ) {}

    static get supported(): boolean {
        return (
            typeof MediaRecorder !== 'undefined' &&
            pickRecordingMimeType((t) => MediaRecorder.isTypeSupported(t)) !==
                null
        );
    }

    start(stream: MediaStream): boolean {
        const mimeType = CaptureRecorder.supported
            ? pickRecordingMimeType((t) => MediaRecorder.isTypeSupported(t))
            : null;
        if (!mimeType) return false;
        this.chunks = [];
        this.recorder = new MediaRecorder(stream, {
            mimeType,
            videoBitsPerSecond: 8_000_000,
            audioBitsPerSecond: 128_000,
        });
        this.recorder.ondataavailable = (event) => {
            if (event.data.size > 0) this.chunks.push(event.data);
        };
        this.recorder.onstop = () => {
            const blob = new Blob(this.chunks, { type: mimeType });
            this.chunks = [];
            if (blob.size > 0) {
                downloadBlob(
                    blob,
                    captureFileName('video', recordingExtension(mimeType))
                );
                this.onSaved();
            }
        };
        this.recorder.start(1000);
        this.onSeconds(0);
        const startedAt = Date.now();
        this.timer = setInterval(
            () => this.onSeconds(Math.floor((Date.now() - startedAt) / 1000)),
            500
        );
        return true;
    }

    stop(): void {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        if (this.recorder && this.recorder.state !== 'inactive')
            this.recorder.stop();
        this.recorder = null;
    }
}

/** Save the current frame as a PNG download; false when no frame yet. */
export function saveCaptureScreenshot(video: HTMLVideoElement): boolean {
    if (video.videoWidth === 0) return false;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')?.drawImage(video, 0, 0);
    canvas.toBlob((blob) => {
        if (blob) downloadBlob(blob, captureFileName('photo', 'png'));
    }, 'image/png');
    return true;
}
