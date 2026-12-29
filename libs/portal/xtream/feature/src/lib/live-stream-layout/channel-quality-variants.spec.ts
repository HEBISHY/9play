import {
    channelQualityBaseKey,
    channelQualityLabel,
    channelQualityVariants,
    preferredChannelQualityVariant,
} from './channel-quality-variants';

const channel = (xtream_id: number, name: string) => ({ xtream_id, name });

const catalog = [
    channel(1, 'beIN SPORTS 1 SD'),
    channel(2, 'beIN SPORTS 1 HD'),
    channel(3, 'beIN SPORTS 1 FHD'),
    channel(4, 'beIN SPORTS 1 4K'),
    channel(5, 'beIN SPORTS 2 HD'),
    channel(6, 'ON Sport MAX HD'),
    channel(7, 'ON Sport SD'),
    channel(8, 'ON Sport HD'),
    channel(9, 'SSC 1 720p'),
    channel(10, 'SSC 1 1080p'),
    channel(11, 'Thmanyah Full HD'),
    channel(12, 'Thmanyah SD'),
];

describe('channel quality variants', () => {
    it('reads the quality marker from the name', () => {
        expect(channelQualityLabel(channel(1, 'beIN 1 SD'))).toBe('SD');
        expect(channelQualityLabel(channel(1, 'beIN 1 HD'))).toBe('HD');
        expect(channelQualityLabel(channel(1, 'beIN 1 FHD'))).toBe('FHD');
        expect(channelQualityLabel(channel(1, 'beIN 1 4K'))).toBe('4K');
        expect(channelQualityLabel(channel(1, 'SSC 1 720p'))).toBe('HD');
        expect(channelQualityLabel(channel(1, 'SSC 1 1080p'))).toBe('FHD');
        expect(channelQualityLabel(channel(1, 'Thmanyah Full HD'))).toBe('FHD');
        expect(channelQualityLabel(channel(1, 'beIN 1'))).toBeNull();
    });

    it('removes only the quality marker from the identity', () => {
        expect(channelQualityBaseKey(channel(1, 'beIN SPORTS 1 HD'))).toBe(
            'bein sport 1'
        );
        expect(channelQualityBaseKey(channel(1, 'ON Sport MAX HD'))).toBe(
            'on sport max'
        );
        expect(channelQualityBaseKey(channel(1, 'Thmanyah Full HD'))).toBe(
            'thmanyah'
        );
    });

    it('groups copies of one channel in menu order', () => {
        const variants = channelQualityVariants(catalog, catalog[0]);
        expect(variants.map((variant) => variant.label)).toEqual([
            '4K',
            'FHD',
            'HD',
            'SD',
        ]);
        expect(variants.map((variant) => variant.item.xtream_id)).toEqual([
            4, 3, 2, 1,
        ]);
    });

    it('never groups a different channel number or edition', () => {
        const bein2 = channelQualityVariants(catalog, catalog[4]);
        expect(bein2.map((variant) => variant.item.xtream_id)).toEqual([5]);

        const onMax = channelQualityVariants(catalog, catalog[5]);
        expect(onMax.map((variant) => variant.item.xtream_id)).toEqual([6]);

        const onPlain = channelQualityVariants(catalog, catalog[6]);
        expect(onPlain.map((variant) => variant.item.xtream_id)).toEqual([
            8, 7,
        ]);
    });

    it('opens HD by default instead of SD', () => {
        const preferred = preferredChannelQualityVariant(
            catalog,
            catalog[0],
            null
        );
        expect(preferred.label).toBe('HD');
        expect(preferred.item.xtream_id).toBe(2);
    });

    it('opens the saved quality when it still exists', () => {
        const preferred = preferredChannelQualityVariant(
            catalog,
            catalog[1],
            'SD'
        );
        expect(preferred.label).toBe('SD');
        expect(preferred.item.xtream_id).toBe(1);
    });

    it('falls back to HD when the saved quality is gone', () => {
        const preferred = preferredChannelQualityVariant(
            [catalog[0], catalog[1]],
            catalog[0],
            '4K'
        );
        expect(preferred.label).toBe('HD');
    });
    it('groups Sport/Sports spellings and opens HD over FHD', () => {
        const mixed = [channel(1,'beIN Sport 2 FHD'),channel(2,'beIN Sports 2 HD'),channel(3,'beIN Sports 2 SD')];
        expect(channelQualityVariants(mixed, mixed[0]).map(v=>v.item.xtream_id)).toEqual([1,2,3]);
        expect(preferredChannelQualityVariant(mixed, mixed[0], null).item.xtream_id).toBe(2);
    });

    it('STRICT: attached quality, leading zeros, Arabic digits group as one', () => {
        const copies = [
            channel(1, 'beIN SPORTS 01 SD'),
            channel(2, 'beIN SPORTS 1HD'),
            channel(3, 'beIN SPORTS ١ FHD'),
            channel(4, 'beIN SPORTS 2 HD'),
        ];
        const variants = channelQualityVariants(copies, copies[0]);
        expect(variants.map((v) => v.item.xtream_id)).toEqual([3, 2, 1]);
        expect(preferredChannelQualityVariant(copies, copies[0], null).item.xtream_id).toBe(2);
    });

    it('STRICT: saved unmarked choice beats the HD default', () => {
        const copies = [channel(1, 'SSC 1'), channel(2, 'SSC 1 HD')];
        expect(preferredChannelQualityVariant(copies, copies[1], 'NONE').item.xtream_id).toBe(1);
        expect(preferredChannelQualityVariant(copies, copies[0], null).item.xtream_id).toBe(2);
    });
});
