/**
 * The radio section's fixed station list: Qur'an radio stations from
 * several countries plus Sunni Islamic stations, and nothing else.
 * Subscription radio categories (music/singer stations) are deliberately
 * NOT shown here — the owner approved this exact list on 2026-12-23
 * («حط إذاعات القرآن الكريم من جميع الدول فقط والإذاعات الإسلامية
 * السنية», «مش عاوز محطات الراديو المخالفة شرعيا»), with إذاعة القرآن
 * الكريم من القاهرة first, always, subscription or not.
 *
 * Every stream URL below is the broadcaster's own official stream and
 * was fetched and verified live on 2026-12-23 (playlist/segment or
 * audio bytes actually flowed). Stations whose official stream could
 * not be verified that day were left out rather than shipped dead:
 * Kuwait (geo-blocked official platform), Abu Dhabi (signed rotating
 * URL, 403), Morocco محمد السادس (token-gated HLS), Nablus (audio MP3
 * unreachable, only a heavy video HLS answered), صوت الإسلام قطر
 * (official site unreachable), and Tripoli Libya (official site 502).
 */

/** One fixed station of the approved radio list. */
export interface XtreamRadioStation {
    /** Stable list identity. */
    readonly key: string;
    readonly name: string;
    readonly icon: string;
    /** The broadcaster's official direct stream URL. */
    readonly streamUrl: string;
    /**
     * Engine family for the shared web player. Extensionless Icecast
     * URLs would otherwise be routed to the MPEG-TS engine by URL shape
     * alone, so audio streams declare `native` explicitly.
     */
    readonly sourceKind: 'hls' | 'native';
}

/**
 * إذاعة القرآن الكريم من القاهرة — always first. The stream is the
 * station's own HLS broadcast, the one its official platform
 * (misrquran.gov.eg, National Media Authority / MCIT) plays, served
 * from webvideocore.net with open CORS; verified live again on
 * 2026-12-23.
 */
export const CAIRO_QURAN_RADIO_STATION: XtreamRadioStation = {
    key: 'fixed:cairo-quran-radio',
    name: 'إذاعة القرآن الكريم من القاهرة',
    icon: 'https://misrquran.gov.eg/img/radio.png',
    streamUrl:
        'https://service.webvideocore.net/CL1olYogIrDWvwqiIKK7eCxOS4PStqG9DuEjAr2ZjZQtvS3d4y9r0cvRhvS17SGN/a_7a4vuubc6mo8.m3u8',
    sourceKind: 'hls',
};

/** The approved stations, in the approved order, Cairo first. */
export const APPROVED_RADIO_STATIONS: readonly XtreamRadioStation[] = [
    CAIRO_QURAN_RADIO_STATION,
    {
        // Saudi Broadcasting Authority, Saudi Radio+ channel 4.
        key: 'fixed:saudi-quran-radio',
        name: 'إذاعة القرآن الكريم — السعودية',
        icon: '',
        streamUrl:
            'https://live.kwikmotion.com/sbrksaquranradiolive/ksaquranradio/playlist.m3u8',
        sourceKind: 'hls',
    },
    {
        // Qatar Media Corporation, quranradio.qa (103.4 FM).
        key: 'fixed:qatar-quran-radio',
        name: 'إذاعة القرآن الكريم من الدوحة — قطر',
        icon: '',
        streamUrl:
            'https://live.kwikmotion.com/qmcquranradiolive/quranradio/playlist.m3u8',
        sourceKind: 'hls',
    },
    {
        // Qatar Media Corporation, recitations-only channel.
        key: 'fixed:qatar-quran-radio-2',
        name: 'إذاعة القرآن الكريم 2 (تلاوات فقط) — قطر',
        icon: '',
        streamUrl:
            'https://live.kwikmotion.com/qmcquranradio2live/quranradio2/playlist.m3u8',
        sourceKind: 'hls',
    },
    {
        // Sharjah Broadcasting Authority (102.7 FM), audio stream on the
        // same official CDN path as its HLS.
        key: 'fixed:sharjah-quran-radio',
        name: 'إذاعة القرآن الكريم من الشارقة — الإمارات',
        icon: '',
        streamUrl:
            'https://l3.itworkscdn.net/smcquranlive/quranradiolive/icecast.audio',
        sourceKind: 'native',
    },
    {
        // Bahrain Ministry of Information (106.1 FM).
        key: 'fixed:bahrain-quran-radio',
        name: 'إذاعة القرآن الكريم — البحرين',
        icon: '',
        streamUrl:
            'https://5c7b683162943.streamlock.net/live/ngrp:radio-106-1_all/playlist.m3u8',
        sourceKind: 'hls',
    },
    {
        // Jordan Radio and Television Corporation (93.1 FM).
        key: 'fixed:jordan-quran-radio',
        name: 'إذاعة القرآن الكريم — الأردن',
        icon: '',
        streamUrl: 'https://jrtv-live.ercdn.net/jrradio/quranradio.m3u8',
        sourceKind: 'hls',
    },
    {
        // Radio Algérienne, Radio Coran.
        key: 'fixed:algeria-quran-radio',
        name: 'إذاعة القرآن الكريم — الجزائر',
        icon: '',
        streamUrl: 'https://webradio1.tda.dz:8001/Coran_64K.mp3',
        sourceKind: 'native',
    },
    {
        // Tunisian Radio Establishment, Zitouna.
        key: 'fixed:tunisia-zitouna-radio',
        name: 'إذاعة الزيتونة للقرآن الكريم — تونس',
        icon: '',
        streamUrl: 'https://radio.radiotunisienne.tn/radiozaitouna',
        sourceKind: 'native',
    },
    {
        // Saudi Broadcasting Authority, Saudi Radio+ channel 1.
        key: 'fixed:nidaa-al-islam-radio',
        name: 'إذاعة نداء الإسلام من مكة المكرمة — السعودية',
        icon: '',
        streamUrl:
            'https://live.kwikmotion.com/sbrksanedaradiolive/ksanedaradio/playlist.m3u8',
        sourceKind: 'hls',
    },
    {
        // إذاعة السنة, Makkah (radiosunna.com).
        key: 'fixed:al-sunna-radio',
        name: 'إذاعة السنة — السعودية',
        icon: '',
        streamUrl: 'https://radiosunna.radioca.st/stream',
        sourceKind: 'native',
    },
];
