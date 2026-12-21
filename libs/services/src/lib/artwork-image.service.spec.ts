import { ArtworkImageService } from './artwork-image.service';

describe('ArtworkImageService', () => {
    const originalElectron = window.electron;

    afterEach(() => {
        window.electron = originalElectron;
    });

    it('normalizes protocol-relative artwork for direct loading', () => {
        const service = new ArtworkImageService();
        expect(service.directUrl('//cdn.example.test/p.webp')).toBe(
            'https://cdn.example.test/p.webp'
        );
        expect(service.directUrl('null')).toBeUndefined();
    });

    it('fetches a fallback data URL through the bridge once per URL', async () => {
        const fetchArtworkImage = jest
            .fn()
            .mockResolvedValue('data:image/webp;base64,AAAA');
        window.electron = { fetchArtworkImage } as never;
        const service = new ArtworkImageService();

        await expect(
            service.fallbackDataUrl('//cdn.example.test/p.jpg')
        ).resolves.toBe('data:image/webp;base64,AAAA');
        await expect(
            service.fallbackDataUrl('https://cdn.example.test/p.jpg')
        ).resolves.toBe('data:image/webp;base64,AAAA');
        expect(fetchArtworkImage).toHaveBeenCalledTimes(1);
        expect(fetchArtworkImage).toHaveBeenCalledWith(
            'https://cdn.example.test/p.jpg'
        );
    });

    it('resolves null without a bridge (PWA) or for non-http artwork', async () => {
        window.electron = undefined as never;
        const service = new ArtworkImageService();
        await expect(
            service.fallbackDataUrl('https://cdn.example.test/p.jpg')
        ).resolves.toBeNull();
        await expect(
            service.fallbackDataUrl('data:image/png;base64,AAAA')
        ).resolves.toBeNull();
    });
});
