import { cleanEpisodeTitle } from '@iptvnator/shared/interfaces';

/**
 * Whether a provider episode title carries no editorial episode name, so
 * a TMDB name may replace it. Besides the number-only placeholders
 * ("Episode 4", "S04E01"), that includes the decorated forms panels
 * send when they have no name: the series name and code with a literal
 * `undefined` ("Series S01E01 undefined"), the series name repeated
 * after the code ("Blood and Sand - S04E05 - Blood and Sand"), and a
 * bare series-plus-code with nothing after the code. A real name behind
 * the decorations ("Series - S01E01 - The Beginning") is meaningful and
 * stays.
 */
export function isGenericEpisodeTitle(
    title: string | undefined | null,
    seriesTitle?: string | null
): boolean {
    const trimmed = title?.trim() ?? '';
    if (!trimmed) return true;
    if (
        /^(?:(?:episode|серия|эпизод)\s*\d+|\d+|s\d{1,2}\s*e\d{1,3})$/i.test(
            trimmed
        )
    ) {
        return true;
    }

    const cleaned = cleanEpisodeTitle(trimmed, seriesTitle);
    if (!cleaned) return true;
    if (/^(?:(?:episode|серия|эпизод)\s*\d+|\d+)$/i.test(cleaned)) {
        return true;
    }

    // Decorations were stripped and only what stood before the episode
    // code is left: that prefix is the series name in provider titles,
    // not an episode name ("Harbor Lights S01E01 undefined" cleans to
    // "Harbor Lights" when the series name is not known here).
    const code = EPISODE_CODE_TOKEN.exec(trimmed);
    if (code) {
        const prefix = trimmed
            .slice(0, code.index)
            .replace(/[\s\-–—:|·([]+$/, '')
            .trim();
        if (prefix && cleaned.toLowerCase() === prefix.toLowerCase()) {
            return true;
        }
    }
    return false;
}

const EPISODE_CODE_TOKEN =
    /(?:^|[\s([]|[-–—:|·])(?:s\d{1,2}\s*[._-]?\s*e\d{1,3}|\d{1,2}x\d{1,3})(?=$|[\s)\]]|[-–—:|·])/i;
