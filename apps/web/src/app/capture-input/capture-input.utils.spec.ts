import {
    captureErrorKey,
    cleanDeviceLabel,
    dedupeDevices,
    deviceBadge,
    captureFileName,
    clampVolume,
    formatElapsed,
    isRetryableCaptureError,
    pickRecordingMimeType,
    qualityConstraints,
    recordingExtension,
    resolveSavedDevice,
    withSavedDevice,
} from './capture-input.utils';

describe('capture-input utils', () => {
    it('uses ideal (never exact) quality constraints', () => {
        expect(qualityConstraints('720p30')).toEqual({
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 },
        });
        expect(qualityConstraints('auto').width).toEqual({ ideal: 1920 });
    });

    it('maps getUserMedia errors to actionable messages', () => {
        expect(captureErrorKey({ name: 'NotAllowedError' })).toBe(
            'CAPTURE.ERROR_PERMISSION'
        );
        expect(captureErrorKey({ name: 'NotFoundError' })).toBe(
            'CAPTURE.ERROR_NOT_FOUND'
        );
        expect(captureErrorKey({ name: 'NotReadableError' })).toBe(
            'CAPTURE.ERROR_BUSY'
        );
        expect(captureErrorKey(new Error('x'))).toBe('CAPTURE.ERROR');
        expect(isRetryableCaptureError({ name: 'NotAllowedError' })).toBe(
            false
        );
        expect(isRetryableCaptureError({ name: 'NotFoundError' })).toBe(true);
    });

    it('clamps volume and formats recording time', () => {
        expect(clampVolume(2)).toBe(1);
        expect(clampVolume(-1)).toBe(0);
        expect(clampVolume(Number.NaN)).toBe(1);
        expect(formatElapsed(65)).toBe('01:05');
        expect(formatElapsed(3725)).toBe('1:02:05');
    });

    it('restores the remembered device by id, then by name', () => {
        const devices = [
            { deviceId: 'new-id', label: 'USB Video' },
            { deviceId: 'cam-2', label: 'Integrated Camera' },
        ];
        expect(
            resolveSavedDevice(devices, 'cam-2', 'USB Video')?.deviceId
        ).toBe('cam-2');
        // deviceId changed after a restart: match the remembered name.
        expect(
            resolveSavedDevice(devices, 'old-id', 'USB Video')?.deviceId
        ).toBe('new-id');
        expect(resolveSavedDevice(devices, 'gone', 'Gone')).toBeNull();
        expect(resolveSavedDevice(devices, '', '')).toBeNull();
        // Remembered device stays visible before enumeration reveals it.
        expect(withSavedDevice([], 'old-id', 'USB Video')).toEqual([
            { deviceId: 'old-id', label: 'USB Video' },
        ]);
        expect(withSavedDevice(devices, 'new-id', 'USB Video')).toEqual(
            devices
        );
    });

    it('cleans long repeated device names and badges capture devices', () => {
        expect(cleanDeviceLabel('USB Video')).toBe('USB Video');
        expect(cleanDeviceLabel('Integrated Camera: Integrated Camera')).toBe(
            'Integrated Camera'
        );
        expect(
            cleanDeviceLabel('Default - Microphone (USB Audio Device)')
        ).toBe('USB Audio Device');
        expect(cleanDeviceLabel('HDMI Capture (534d:2109)')).toBe(
            'HDMI Capture'
        );
        expect(deviceBadge('USB Video')).toBe('USB');
        expect(deviceBadge('HDMI Capture Device')).toBe('HDMI');
        expect(deviceBadge('Integrated Camera')).toBeNull();
    });

    it('dedupes alias listings but keeps identical real devices', () => {
        expect(
            dedupeDevices([
                { deviceId: 'default', label: 'USB Video' },
                { deviceId: 'real-1', label: 'USB Video' },
                { deviceId: 'real-1', label: 'USB Video' },
                { deviceId: 'real-2', label: 'USB Video' },
            ]).map((d) => d.deviceId)
        ).toEqual(['real-1', 'real-2']);
    });

    it('picks a supported recording type and names files', () => {
        expect(pickRecordingMimeType((t) => t === 'video/mp4')).toBe(
            'video/mp4'
        );
        expect(pickRecordingMimeType(() => false)).toBeNull();
        expect(recordingExtension('video/mp4')).toBe('mp4');
        expect(recordingExtension('video/webm;codecs=vp9')).toBe('webm');
        expect(
            captureFileName('photo', 'png', new Date(2026, 11, 21, 9, 5, 3))
        ).toBe('9play-capture-photo-20261221-090503.png');
    });
});
