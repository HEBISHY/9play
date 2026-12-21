import { fetchArtworkImageDataUrl } from './artwork-image';

const WEBP_BYTES = Buffer.from([
    0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);

function requestReturning(data: Buffer, contentType = 'application/octet-stream') {
    return jest.fn().mockResolvedValue({
        data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
        headers: { 'content-type': contentType },
    });
}

describe('fetchArtworkImageDataUrl', () => {
    it('returns a data URL sniffed from bytes, ignoring a wrong Content-Type', async () => {
        const request = requestReturning(WEBP_BYTES);
        const result = await fetchArtworkImageDataUrl(
            '//cdn.example.test/poster.jpg',
            request as never
        );
        expect(result).toBe(
            `data:image/webp;base64,${WEBP_BYTES.toString('base64')}`
        );
        const [url, config] = request.mock.calls[0];
        expect(url).toBe('https://cdn.example.test/poster.jpg');
        expect(config.headers.Referer).toBe('https://cdn.example.test/');
        expect(config.headers['User-Agent']).not.toContain('Electron');
    });

    it('rejects non-image bytes and non-http URLs without requesting', async () => {
        const request = requestReturning(Buffer.from('<html>blocked</html>'));
        await expect(
            fetchArtworkImageDataUrl('https://cdn.example.test/p.jpg', request as never)
        ).resolves.toBeNull();

        const untouched = jest.fn();
        await expect(
            fetchArtworkImageDataUrl('file:///etc/passwd', untouched as never)
        ).resolves.toBeNull();
        await expect(
            fetchArtworkImageDataUrl(
                'https://user:pass@cdn.example.test/p.jpg',
                untouched as never
            )
        ).resolves.toBeNull();
        expect(untouched).not.toHaveBeenCalled();
    });

    it('returns null when the host refuses the request', async () => {
        const request = jest.fn().mockRejectedValue(new Error('403'));
        await expect(
            fetchArtworkImageDataUrl('https://cdn.example.test/p.jpg', request as never)
        ).resolves.toBeNull();
    });
});
