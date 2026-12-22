import type {
    XtreamCategory,
    XtreamLiveStream,
} from '@iptvnator/shared/interfaces';
import {
    isXtreamRadioCategory,
    selectXtreamRadioStations,
} from './xtream-radio.utils';

const category = (overrides: Partial<XtreamCategory>): XtreamCategory => ({
    category_id: '1',
    category_name: 'General',
    parent_id: 0,
    ...overrides,
});

const station = (overrides: Partial<XtreamLiveStream>): XtreamLiveStream =>
    ({
        num: 1,
        name: 'Station',
        stream_type: 'live',
        stream_id: 1,
        stream_icon: '',
        added: '',
        category_id: '1',
        custom_sid: '',
        direct_source: '',
        tv_archive: 0,
        tv_archive_duration: 0,
        ...overrides,
    }) as XtreamLiveStream;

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
                station({ stream_id: 1, category_id: '10' }),
                station({ stream_id: 2, category_id: '20' }),
                station({ stream_id: 3, category_id: '20' }),
            ]
        );
        expect(stations.map((item) => item.stream_id)).toEqual([2, 3]);
    });

    it('matches Electron row ids as well as provider ids', () => {
        const stations = selectXtreamRadioStations(
            [category({ id: 7, category_id: '20', category_name: 'Radio' })],
            [station({ stream_id: 2, category_id: '7' })]
        );
        expect(stations).toHaveLength(1);
    });

    it('reads Electron SQLite category rows (name/xtream_id)', () => {
        const stations = selectXtreamRadioStations(
            [{ id: 7, xtream_id: 20, name: 'راديو', hidden: false }],
            [
                station({ stream_id: 2, category_id: '7' }),
                station({ stream_id: 3, category_id: '9' }),
            ]
        );
        expect(stations.map((item) => item.stream_id)).toEqual([2]);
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
                [station({ category_id: '20' })]
            )
        ).toEqual([]);
        expect(selectXtreamRadioStations([], [station({})])).toEqual([]);
    });
});
