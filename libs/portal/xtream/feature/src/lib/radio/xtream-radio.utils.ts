/**
 * Xtream has no radio content type: stations arrive as ordinary live
 * streams inside a radio-named live category (e.g. «راديو», "Radio",
 * "إذاعات"). The radio section is that category, lifted out of Live TV
 * into its own page beside Live/Movies/Series.
 */
const RADIO_CATEGORY_PATTERN = /(^|[^a-z])radio([^a-z]|$)|راديو|إذاع|اذاع/i;

/**
 * A live category in either shape the store carries: the panel API's
 * (`category_id`/`category_name`) or Electron's SQLite row
 * (`id`/`xtream_id`/`name`).
 */
export interface XtreamRadioCategoryLike {
    readonly id?: number;
    readonly category_id?: string | number;
    readonly category_name?: string;
    readonly name?: string;
    readonly xtream_id?: number;
    readonly hidden?: boolean;
}

/**
 * A live stream in either shape the store carries. Electron's SQLite
 * rows (`selectContentFields`) name the fields `title`/`poster_url`/
 * `xtream_id` and point `category_id` at the category row id; the PWA
 * keeps the panel API's `name`/`stream_icon`/`stream_id` alongside the
 * normalized `title`/`poster_url`/`xtream_id`. Reading only the API
 * names leaves every Electron station nameless and unplayable, which
 * is why Live TV reads `title ?? name`, `poster_url ?? stream_icon`
 * and `xtream_id` — and so does this.
 */
export interface XtreamRadioStreamLike {
    readonly category_id?: string | number | null;
    readonly name?: string | null;
    readonly poster_url?: string | null;
    readonly stream_icon?: string | null;
    readonly stream_id?: number | string | null;
    readonly title?: string | null;
    readonly xtream_id?: number | string | null;
}

/** One station, normalized from either store shape. */
export interface XtreamRadioStation {
    /** Stable list identity, across both station kinds. */
    readonly key: string;
    readonly name: string;
    readonly icon: string;
    /** Provider stream id — the id the live endpoint is built from. */
    readonly xtreamId?: number;
    /** Direct stream URL, for the fixed station below. */
    readonly streamUrl?: string;
}

/**
 * إذاعة القرآن الكريم من القاهرة, always in the radio section —
 * subscription or not. The stream is the station's own HLS broadcast,
 * the one its official platform (misrquran.gov.eg, National Media
 * Authority / MCIT) plays, served from webvideocore.net with open
 * CORS; verified live (200, application/vnd.apple.mpegurl) on
 * 2026-12-22. It plays through the same web player as the
 * subscription stations, whose live endpoint is HLS/TS too.
 */
export const CAIRO_QURAN_RADIO_STATION: XtreamRadioStation = {
    key: 'fixed:cairo-quran-radio',
    name: 'إذاعة القرآن الكريم من القاهرة',
    icon: 'https://misrquran.gov.eg/img/radio.png',
    streamUrl:
        'https://service.webvideocore.net/CL1olYogIrDWvwqiIKK7eCxOS4PStqG9DuEjAr2ZjZQtvS3d4y9r0cvRhvS17SGN/a_7a4vuubc6mo8.m3u8',
};

export function isXtreamRadioCategory(
    category: XtreamRadioCategoryLike
): boolean {
    const name = (category.category_name ?? category.name ?? '').trim();
    return name.length > 0 && RADIO_CATEGORY_PATTERN.test(name);
}

/**
 * Stations of every visible radio category, in catalog order. A stream
 * names its category by provider id in the PWA and by SQLite row id in
 * Electron, so every id a category carries matches. Rows without a
 * usable provider id cannot be played and are dropped.
 */
export function selectXtreamRadioStations(
    categories: readonly XtreamRadioCategoryLike[],
    streams: readonly XtreamRadioStreamLike[]
): XtreamRadioStation[] {
    const radioCategoryIds = new Set<string>();
    for (const category of categories) {
        if (category.hidden) continue;
        if (!isXtreamRadioCategory(category)) continue;
        for (const id of [
            category.id,
            category.category_id,
            category.xtream_id,
        ]) {
            if (id != null) radioCategoryIds.add(String(id));
        }
    }
    if (radioCategoryIds.size === 0) return [];

    const stations: XtreamRadioStation[] = [];
    for (const stream of streams) {
        if (!radioCategoryIds.has(String(stream.category_id))) continue;
        const xtreamId = Number(stream.xtream_id ?? stream.stream_id);
        if (!Number.isFinite(xtreamId) || xtreamId <= 0) continue;
        stations.push({
            key: `xtream:${xtreamId}`,
            xtreamId,
            name: (stream.title ?? stream.name ?? '').trim(),
            icon: (stream.poster_url ?? stream.stream_icon ?? '').trim(),
        });
    }
    return stations;
}
