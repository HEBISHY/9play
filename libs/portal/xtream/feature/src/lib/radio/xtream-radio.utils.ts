import type { XtreamLiveStream } from '@iptvnator/shared/interfaces';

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

export function isXtreamRadioCategory(
    category: XtreamRadioCategoryLike
): boolean {
    const name = (category.category_name ?? category.name ?? '').trim();
    return name.length > 0 && RADIO_CATEGORY_PATTERN.test(name);
}

/**
 * Stations of every visible radio category, in catalog order. A stream
 * names its category by provider id in the PWA and by SQLite row id in
 * Electron, so every id a category carries matches.
 */
export function selectXtreamRadioStations(
    categories: readonly XtreamRadioCategoryLike[],
    streams: readonly XtreamLiveStream[]
): XtreamLiveStream[] {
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
    return streams.filter((stream) =>
        radioCategoryIds.has(String(stream.category_id))
    );
}
