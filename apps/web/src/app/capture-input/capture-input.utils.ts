export type CaptureQuality =
    'auto' | '1080p60' | '1080p30' | '720p60' | '720p30' | '480p30';
export type CaptureFit = 'contain' | 'cover';

export const CAPTURE_QUALITIES: readonly CaptureQuality[] = [
    'auto',
    '1080p60',
    '1080p30',
    '720p60',
    '720p30',
    '480p30',
];

const QUALITY_SIZE: Record<
    Exclude<CaptureQuality, 'auto'>,
    [number, number, number]
> = {
    '1080p60': [1920, 1080, 60],
    '1080p30': [1920, 1080, 30],
    '720p60': [1280, 720, 60],
    '720p30': [1280, 720, 30],
    '480p30': [854, 480, 30],
};

/** Ideal (never exact) size/rate so a receiver that cannot match still opens. */
export function qualityConstraints(
    quality: CaptureQuality
): Pick<MediaTrackConstraints, 'width' | 'height' | 'frameRate'> {
    const [width, height, frameRate] =
        quality === 'auto' ? [1920, 1080, 60] : QUALITY_SIZE[quality];
    return {
        width: { ideal: width },
        height: { ideal: height },
        frameRate: { ideal: frameRate },
    };
}

export function isCaptureQuality(
    value: string | null
): value is CaptureQuality {
    return CAPTURE_QUALITIES.includes(value as CaptureQuality);
}

export function clampVolume(value: number): number {
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
}

/** Map a getUserMedia failure to the message that tells the user what to fix. */
export function captureErrorKey(error: unknown): string {
    const name = (error as { name?: string } | null)?.name ?? '';
    if (name === 'NotAllowedError' || name === 'SecurityError')
        return 'CAPTURE.ERROR_PERMISSION';
    if (name === 'NotFoundError' || name === 'OverconstrainedError')
        return 'CAPTURE.ERROR_NOT_FOUND';
    if (name === 'NotReadableError' || name === 'AbortError')
        return 'CAPTURE.ERROR_BUSY';
    return 'CAPTURE.ERROR';
}

/** Errors worth one retry with looser constraints (stale device, busy audio). */
export function isRetryableCaptureError(error: unknown): boolean {
    const name = (error as { name?: string } | null)?.name ?? '';
    return [
        'NotFoundError',
        'OverconstrainedError',
        'NotReadableError',
    ].includes(name);
}

const RECORDING_MIME_TYPES = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
] as const;

export function pickRecordingMimeType(
    isSupported: (type: string) => boolean
): string | null {
    return RECORDING_MIME_TYPES.find((type) => isSupported(type)) ?? null;
}

export function recordingExtension(mimeType: string): string {
    return mimeType.includes('mp4') ? 'mp4' : 'webm';
}

export function captureFileName(
    kind: 'photo' | 'video',
    ext: string,
    now = new Date()
): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp =
        `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
        `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    return `9play-capture-${kind}-${stamp}.${ext}`;
}

export function formatElapsed(totalSeconds: number): string {
    const s = Math.max(0, Math.floor(totalSeconds));
    const pad = (n: number) => String(n).padStart(2, '0');
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

export function downloadBlob(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export interface CaptureDeviceOption {
    deviceId: string;
    label: string;
}

/**
 * Find the remembered device in a fresh enumeration. Chromium can hand
 * out a new deviceId after a restart/replug, so fall back to matching
 * the remembered label (e.g. "USB Video") when the id is gone.
 */
export function resolveSavedDevice(
    devices: readonly CaptureDeviceOption[],
    savedId: string,
    savedLabel: string
): CaptureDeviceOption | null {
    if (!savedId && !savedLabel) return null;
    return (
        devices.find((d) => savedId && d.deviceId === savedId) ??
        devices.find((d) => savedLabel && d.label === savedLabel) ??
        null
    );
}

/**
 * Options for the device picker: the remembered device stays visible
 * (selected, by name) even before permission/enumeration reveals it,
 * instead of the picker silently falling back to "Default device".
 */
export function withSavedDevice(
    devices: readonly CaptureDeviceOption[],
    savedId: string,
    savedLabel: string
): CaptureDeviceOption[] {
    if (!savedId || devices.some((d) => d.deviceId === savedId))
        return [...devices];
    return [{ deviceId: savedId, label: savedLabel || savedId }, ...devices];
}

/** Short, human device name for display; the raw label is kept for matching. */
export function cleanDeviceLabel(rawLabel: string): string {
    let label = rawLabel.replace(/\s+/g, ' ').trim();
    label = label.replace(/^(default|communications)\s*-\s*/i, '');
    label = label
        .replace(/\([0-9a-f]{4}:[0-9a-f]{4}\)/gi, '')
        .replace(/\(r\)|®|™/gi, '')
        .trim();
    // "Integrated Camera: Integrated Camera" / "USB Video - USB Video"
    const parts = label.split(/\s*[:\-–]\s*/).filter(Boolean);
    if (
        parts.length > 1 &&
        parts[0].toLowerCase() === parts[parts.length - 1].toLowerCase()
    )
        label = parts[0];
    // "Microphone (USB Audio Device)" reads better as the device itself.
    const paren = label.match(
        /^(.*?)\s*\(([^)]*(?:usb|hdmi|capture)[^)]*)\)$/i
    );
    if (paren && /^(microphone|speaker|camera|webcam)$/i.test(paren[1].trim()))
        label = paren[2].trim();
    return label.replace(/\s{2,}/g, ' ').trim() || rawLabel.trim();
}

export function deviceBadge(rawLabel: string): 'USB' | 'HDMI' | null {
    if (/usb/i.test(rawLabel)) return 'USB';
    if (/hdmi|capture/i.test(rawLabel)) return 'HDMI';
    return null;
}

/**
 * Drop enumeration duplicates: the same device listed again under the
 * "default"/"communications" alias ids, or repeated ids. Two genuinely
 * identical devices keep both entries (the picker numbers them).
 */
export function dedupeDevices(
    devices: readonly CaptureDeviceOption[]
): CaptureDeviceOption[] {
    const byLabel = new Map<string, CaptureDeviceOption[]>();
    for (const device of devices) {
        const key = device.label.trim().toLowerCase();
        byLabel.set(key, [...(byLabel.get(key) ?? []), device]);
    }
    const seenIds = new Set<string>();
    const result: CaptureDeviceOption[] = [];
    for (const device of devices) {
        if (seenIds.has(device.deviceId)) continue;
        const aliases = byLabel.get(device.label.trim().toLowerCase()) ?? [];
        const isAliasId =
            device.deviceId === 'default' ||
            device.deviceId === 'communications';
        if (isAliasId && aliases.some((d) => d.deviceId !== device.deviceId))
            continue;
        seenIds.add(device.deviceId);
        result.push(device);
    }
    return result;
}
