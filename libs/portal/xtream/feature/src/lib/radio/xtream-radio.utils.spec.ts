import {
    APPROVED_RADIO_STATIONS,
    CAIRO_QURAN_RADIO_STATION,
} from './xtream-radio.utils';

describe('APPROVED_RADIO_STATIONS', () => {
    it('puts Cairo Quran Radio first, always', () => {
        expect(APPROVED_RADIO_STATIONS[0]).toBe(CAIRO_QURAN_RADIO_STATION);
        expect(CAIRO_QURAN_RADIO_STATION.name).toBe(
            'إذاعة القرآن الكريم من القاهرة'
        );
        expect(CAIRO_QURAN_RADIO_STATION.streamUrl).toMatch(/\.m3u8$/);
    });

    it('lists only the approved Qur’an and Sunni Islamic stations', () => {
        expect(APPROVED_RADIO_STATIONS.map((station) => station.name)).toEqual(
            [
                'إذاعة القرآن الكريم من القاهرة',
                'إذاعة القرآن الكريم — السعودية',
                'إذاعة القرآن الكريم من الدوحة — قطر',
                'إذاعة القرآن الكريم 2 (تلاوات فقط) — قطر',
                'إذاعة القرآن الكريم من الشارقة — الإمارات',
                'إذاعة القرآن الكريم — البحرين',
                'إذاعة القرآن الكريم — الأردن',
                'إذاعة القرآن الكريم — الجزائر',
                'إذاعة الزيتونة للقرآن الكريم — تونس',
                'إذاعة نداء الإسلام من مكة المكرمة — السعودية',
                'إذاعة السنة — السعودية',
            ]
        );
    });

    it('gives every station a unique key and an https stream', () => {
        const keys = APPROVED_RADIO_STATIONS.map((station) => station.key);
        expect(new Set(keys).size).toBe(keys.length);
        for (const station of APPROVED_RADIO_STATIONS) {
            expect(station.streamUrl).toMatch(/^https:\/\//);
        }
    });

    it('routes HLS manifests to hls and audio streams to native', () => {
        for (const station of APPROVED_RADIO_STATIONS) {
            if (station.streamUrl.endsWith('.m3u8')) {
                expect(station.sourceKind).toBe('hls');
            } else {
                // Extensionless Icecast URLs must not fall into the
                // MPEG-TS engine by URL shape alone.
                expect(station.sourceKind).toBe('native');
            }
        }
    });
});
