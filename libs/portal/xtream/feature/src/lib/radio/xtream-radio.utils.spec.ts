import type { XtreamCategory } from '@iptvnator/shared/interfaces';
import {
    isXtreamRadioCategory,
    selectXtreamRadioStations,
    type XtreamRadioStreamLike,
} from './xtream-radio.utils';

const category = (overrides: Partial<XtreamCategory>): XtreamCategory => ({
    category_id: '1',
    category_name: 'General',
    parent_id: 0,
    ...overrides,
});

/** Panel API / PWA stream shape. */
const apiStation = (
    overrides: Partial<XtreamRadioStreamLike>
): XtreamRadioStreamLike => ({
    name: 'Station',
    stream_id: 1,
    stream_icon: 'https://example.com/station.png',
    category_id: '1',
    ...overrides,
});

/**
 * Electron SQLite row shape (`selectContentFields`): the name, icon
 * and provider id live under `title`/`poster_url`/`xtream_id`, and
 * `category_id` is the category row id. Reading the API field names
 * off this row is what left every station blank and unplayable.
 */
const dbStation = (
    overrides: Partial<XtreamRadioStreamLike>
): XtreamRadioStreamLike =>
    ({
        id: 900,
        category_id: 7,
        title: 'Station',
        poster_url: 'https://example.com/station.png',
        direct_source: null,
        xtream_id: 42,
        type: 'live',
        ...overrides,
    }) as XtreamRadioStreamLike;

describe('isXtreamRadioCategory', () => {
    it.each(['Radio', 'AR | RADIO', 'راديو', 'إذاعات عربية', 'اذاعة القرآن'])(
        'recognises %s',
        (name) => {
            expect(
                isXtreamRadioCategory(category({ category_name: name }))
            ).toBe(true);
        }
    );

    it.each(['Movies', 'أفلام عربية', 'Radiology Docs', ''])(
        'rejects %s',
        (name) => {
            expect(
                isXtreamRadioCategory(category({ category_name: name }))
            ).toBe(false);
        }
    );
});

describe('selectXtreamRadioStations', () => {
    it('lists only the radio category stations, in catalog order', () => {
        const stations = selectXtreamRadioStations(
            [
                category({ category_id: '10', category_name: 'أفلام' }),
                category({ category_id: '20', category_name: 'راديو' }),
            ],
            [
                apiStation({ stream_id: 1, category_id: '10' }),
                apiStation({ stream_id: 2, category_id: '20' }),
                apiStation({ stream_id: 3, category_id: '20' }),
            ]
        );
        expect(stations.map((item) => item.xtreamId)).toEqual([2, 3]);
    });

    it('normalizes Electron SQLite rows (title/poster_url/xtream_id)', () => {
        const stations = selectXtreamRadioStations(
            [{ id: 7, xtream_id: 20, name: 'راديو', hidden: false }],
            [
                dbStation({ title: 'إذاعة أ', xtream_id: 42 }),
                dbStation({ title: 'إذاعة ب', xtream_id: 43, category_id: 9 }),
            ]
        );
        expect(stations).toEqual([
            {
                key: 'xtream:42',
                xtreamId: 42,
                name: 'إذاعة أ',
                icon: 'https://example.com/station.png',
            },
        ]);
    });

    it('prefers the normalized fields when both shapes are present', () => {
        const stations = selectXtreamRadioStations(
            [category({ category_id: '20', category_name: 'Radio' })],
            [
                apiStation({
                    category_id: '20',
                    name: 'API name',
                    title: 'Normalized name',
                    stream_icon: 'https://example.com/api.png',
                    poster_url: 'https://example.com/normalized.png',
                    stream_id: 5,
                    xtream_id: 6,
                }),
            ]
        );
        expect(stations).toEqual([
            {
                key: 'xtream:6',
                xtreamId: 6,
                name: 'Normalized name',
                icon: 'https://example.com/normalized.png',
            },
        ]);
    });

    it('matches Electron row ids as well as provider ids', () => {
        const stations = selectXtreamRadioStations(
            [category({ id: 7, category_id: '20', category_name: 'Radio' })],
            [apiStation({ stream_id: 2, category_id: '7' })]
        );
        expect(stations).toHaveLength(1);
    });

    it('drops rows without a usable provider id', () => {
        const stations = selectXtreamRadioStations(
            [{ id: 7, xtream_id: 20, name: 'راديو', hidden: false }],
            [
                dbStation({ xtream_id: null }),
                dbStation({ xtream_id: 0 }),
                dbStation({ xtream_id: 44 }),
            ]
        );
        expect(stations.map((item) => item.xtreamId)).toEqual([44]);
    });

    it('skips hidden radio categories and returns [] without one', () => {
        expect(
            selectXtreamRadioStations(
                [
                    category({
                        category_id: '20',
                        category_name: 'Radio',
                        ...({ hidden: true } as object),
                    }),
                ],
                [apiStation({ category_id: '20' })]
            )
        ).toEqual([]);
        expect(selectXtreamRadioStations([], [apiStation({})])).toEqual([]);
    });
});
