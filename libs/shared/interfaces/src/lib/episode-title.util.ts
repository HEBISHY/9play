/**
 * Cleans a provider episode title for a list that already names the series
 * and shows the `SxxEyy` label beside it.
 *
 * Panels hand over titles like `Series Name S01E01 undefined` or
 * `Series Name - S01E01 - The Beginning`: the series name and the episode
 * code repeat what the row already says, and a missing episode name is
 * literally the word `undefined` (or `null`) the panel interpolated. What
 * is left after stripping those is the editorial episode name, or an empty
 * string when the panel never had one — callers then fall back to their
 * "Episode N" / `SxxEyy` label instead of repeating the series name.
 *
 * Only the decorations are removed: a real name that merely contains a
 * code-like or placeholder-like word away from the edges (`Undefined
 * Behavior`, `The S01E01 Tapes`) survives untouched.
 */
export function cleanEpisodeTitle(
    title: string | null | undefined,
    seriesTitle?: string | null
): string {
    let cleaned = (title ?? '').replace(/\s+/g, ' ').trim();
    if (!cleaned) return '';

    // Trailing placeholder segments, however the panel joined them:
    // "… - undefined", "… S01E01 undefined", "… (null)".
    cleaned = cleaned.replace(
        /(?:\s*[-–—:|·]\s*|\s+)\(?\s*(?:undefined|null|n\/a)\s*\)?$/i,
        ''
    );
    if (/^\(?\s*(?:undefined|null|n\/a)\s*\)?$/i.test(cleaned)) return '';

    const series = (seriesTitle ?? '').replace(/\s+/g, ' ').trim();
    if (series && startsWithIgnoreCase(cleaned, series)) {
        const rest = cleaned.slice(series.length);
        // Only a prefix decoration: what follows is an explicit
        // separator, the episode code, or nothing. A bare space is not
        // enough — the series name may just start a longer real name.
        const restTrimmed = rest.replace(/^\s+/, '');
        if (
            !restTrimmed ||
            /^[-–—:|·(]/.test(restTrimmed) ||
            EPISODE_CODE_AT_START.test(restTrimmed)
        ) {
            cleaned = rest;
        }
    }

    cleaned = stripEdgeDecorations(cleaned);

    // The code at either edge, with its separators: "S01E01 - Name",
    // "Name - S01E01", "1x02 Name". A code buried mid-name stays.
    cleaned = cleaned
        .replace(EPISODE_CODE_AT_START_WITH_SEPARATOR, '')
        .replace(EPISODE_CODE_AT_END_WITH_SEPARATOR, '');

    cleaned = stripEdgeDecorations(cleaned);

    // A placeholder left behind once the code went ("S01E01 - undefined"
    // was already handled above; "undefined - Name" was not).
    cleaned = cleaned.replace(
        /^\(?\s*(?:undefined|null|n\/a)\s*\)?\s*[-–—:|·]\s*/i,
        ''
    );
    cleaned = stripEdgeDecorations(cleaned);

    if (new RegExp(`^\\(?${EPISODE_CODE}\\)?$`, 'i').test(cleaned)) return '';
    if (series && cleaned.toLowerCase() === series.toLowerCase()) return '';
    return cleaned;
}

const EPISODE_CODE = String.raw`(?:s\d{1,2}\s*[._-]?\s*e\d{1,3}|\d{1,2}x\d{1,3})`;
const EPISODE_CODE_AT_START = new RegExp(`^${EPISODE_CODE}\\b`, 'i');
const EPISODE_CODE_AT_START_WITH_SEPARATOR = new RegExp(
    `^\\(?${EPISODE_CODE}\\)?(?:\\s*[-–—:|·]\\s*|\\s+)`,
    'i'
);
const EPISODE_CODE_AT_END_WITH_SEPARATOR = new RegExp(
    `(?:\\s*[-–—:|·]\\s*|\\s+)\\(?${EPISODE_CODE}\\)?$`,
    'i'
);

function startsWithIgnoreCase(value: string, prefix: string): boolean {
    return value.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase();
}

/** Leftover joiners at the edges after a decoration was cut. */
function stripEdgeDecorations(value: string): string {
    return value
        .replace(/^[\s\-–—:|·]+/, '')
        .replace(/[\s\-–—:|·]+$/, '')
        .trim();
}
