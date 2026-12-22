/**
 * Cleans a provider episode title for a surface that already names the
 * series and/or shows the `SxxEyy` label beside it.
 *
 * Panels hand over titles like `Series Name S01E01 undefined`,
 * `Series Name - S01E01 - The Beginning` or even
 * `Blood and Sand - S04E05 - Blood and Sand`: the series name and the
 * episode code repeat what the surface already says, and a missing
 * episode name is literally the word `undefined` (or `null`) the panel
 * interpolated. What is left after stripping those decorations is the
 * editorial episode name, or an empty string when the panel never had
 * one — callers then fall back to their "Episode N" / `SxxEyy` label
 * instead of repeating the series name.
 *
 * The decorations are recognised wherever the panel put them:
 * - a placeholder (`undefined` / `null` / `n/a`) as its own separated
 *   segment — at either edge, between separators, in parentheses, or
 *   next to the episode code;
 * - everything before the episode code when a name follows the code
 *   (that prefix is the series name in provider titles), and the code
 *   itself;
 * - the series name repeated after the code, at either edge, or as the
 *   whole title — including when it is only known as the text that stood
 *   before the code (`Blood and Sand - S04E05 - Blood and Sand`).
 *
 * A real name that merely contains a code-like or placeholder-like word
 * inside it (`Undefined Behavior`, `The S01E01 Tapes`) survives: a
 * placeholder must stand as its own segment, and a code buried after a
 * single word with no separator is part of the name, not a decoration.
 */
export function cleanEpisodeTitle(
    title: string | null | undefined,
    seriesTitle?: string | null
): string {
    let cleaned = normalize(title);
    const series = normalize(seriesTitle);
    if (!cleaned) return '';

    // Decorations can nest ("Series - S01E01 - Series - undefined"), so
    // strip until nothing changes; each pass only shortens the string.
    for (let pass = 0; pass < 8; pass++) {
        const before = cleaned;
        cleaned = stripPlaceholderSegments(cleaned);
        cleaned = stripEpisodeCode(cleaned, series);
        cleaned = stripSeriesRepetition(cleaned, series);
        cleaned = stripEdgeDecorations(cleaned);
        if (cleaned === before) break;
        if (!cleaned) return '';
    }

    if (isPlaceholder(cleaned)) return '';
    if (series && equalsIgnoreCase(cleaned, series)) return '';
    return cleaned;
}

const PLACEHOLDER = String.raw`(?:undefined|null|n\/a)`;
const SEPARATOR = String.raw`[-–—:|·]`;
const EPISODE_CODE = String.raw`(?:s\d{1,2}\s*[._-]?\s*e\d{1,3}|\d{1,2}x\d{1,3})`;

/**
 * A code standing as its own token: bounded by the edges, whitespace, a
 * separator or brackets — never glued inside a word.
 */
const EPISODE_CODE_TOKEN = new RegExp(
    String.raw`(?:^|[\s([]|${SEPARATOR})(${EPISODE_CODE})(?=$|[\s)\]]|${SEPARATOR})`,
    'i'
);

function normalize(value: string | null | undefined): string {
    return (value ?? '').replace(/\s+/g, ' ').trim();
}

function equalsIgnoreCase(a: string, b: string): boolean {
    return a.toLowerCase() === b.toLowerCase();
}

function isPlaceholder(value: string): boolean {
    return new RegExp(String.raw`^\(?\s*${PLACEHOLDER}\s*\)?$`, 'i').test(
        value
    );
}

/**
 * Removes placeholder segments in any separated position:
 * `undefined - Name`, `Name - undefined`, `Name - undefined - Part`,
 * `S01E01 undefined`, `undefined S01E01`, `Name (null)`, `(undefined)`.
 * A placeholder word inside a name (`Undefined Behavior`) is not a
 * segment and stays.
 */
function stripPlaceholderSegments(value: string): string {
    let cleaned = value;
    // Parenthesised placeholder anywhere: "Name (undefined) - Part".
    cleaned = cleaned.replace(
        new RegExp(String.raw`\(\s*${PLACEHOLDER}\s*\)`, 'gi'),
        ' '
    );
    // Segment between separators, or at an edge next to one:
    // "Name - undefined - Part", "undefined - Name", "Name - undefined".
    cleaned = cleaned.replace(
        new RegExp(
            String.raw`(?:^|\s*${SEPARATOR}\s*)${PLACEHOLDER}(?=\s*${SEPARATOR}|\s*$)`,
            'gi'
        ),
        ' '
    );
    // Placeholder glued to the episode code by a space or separator:
    // "S01E01 undefined", "undefined S01E01", "S01E01 - undefined - Name"
    // (the last is also caught above; this covers the space-joined form).
    cleaned = cleaned.replace(
        new RegExp(String.raw`\b(${EPISODE_CODE})\s+${PLACEHOLDER}\b`, 'gi'),
        '$1'
    );
    cleaned = cleaned.replace(
        new RegExp(String.raw`\b${PLACEHOLDER}\s+(${EPISODE_CODE})\b`, 'gi'),
        '$1'
    );
    // Trailing space-joined placeholder: "Series Name undefined".
    cleaned = cleaned.replace(
        new RegExp(String.raw`\s+${PLACEHOLDER}$`, 'i'),
        ''
    );
    return stripEdgeDecorations(cleaned.replace(/\s+/g, ' '));
}

/**
 * Drops the episode code and, when a name follows it, everything before
 * the code — in provider titles that prefix is the series name. When
 * nothing follows the code the prefix may be the editorial name
 * (`The Beginning - S01E01`), so it stays unless it is the series name.
 * The text after the code also loses a repetition of that prefix or of
 * the series name (`Blood and Sand - S04E05 - Blood and Sand`).
 */
function stripEpisodeCode(value: string, series: string): string {
    const match = EPISODE_CODE_TOKEN.exec(value);
    if (!match) return value;

    const codeStart = match.index + match[0].length - match[1].length;
    const codeEnd = codeStart + match[1].length;
    // Brackets that wrapped the code ("(S01E01) Name") go with it; a
    // bracket that belongs to the name itself stays.
    const prefix = stripEdgeDecorations(
        value.slice(0, codeStart).replace(/[([]\s*$/, '')
    );
    const suffix = stripEdgeDecorations(
        value.slice(codeEnd).replace(/^\s*[)\]]/, '')
    );

    // A code after a single unseparated word is part of a real name
    // ("The S01E01 Tapes"), not a provider decoration — unless that word
    // is the series name itself ("Fargo S01E01 undefined").
    const prefixIsDecoration =
        !prefix ||
        /[-–—:|·([]\s*$/.test(value.slice(0, codeStart)) ||
        prefix.includes(' ') ||
        (series !== '' && equalsIgnoreCase(prefix, series));
    if (!prefixIsDecoration) return value;

    if (!suffix) {
        return series && equalsIgnoreCase(prefix, series) ? '' : prefix;
    }

    let rest = suffix;
    // The name after the code repeating what stood before it, or the
    // series name: "… - S04E05 - Blood and Sand", "… - S01E01 - Series
    // - The Beginning".
    rest = stripLeadingRepetition(rest, prefix);
    rest = stripLeadingRepetition(rest, series);
    return stripEdgeDecorations(rest);
}

/** The series name repeated at either edge of what is left. */
function stripSeriesRepetition(value: string, series: string): string {
    if (!series || !value) return value;
    if (equalsIgnoreCase(value, series)) return '';

    let cleaned = stripLeadingRepetition(value, series);
    // Trailing: "The Beginning - Series Name".
    if (cleaned.length > series.length) {
        const tail = cleaned.slice(cleaned.length - series.length);
        const beforeTail = cleaned.slice(0, cleaned.length - series.length);
        if (
            equalsIgnoreCase(tail, series) &&
            new RegExp(String.raw`(?:^|\s*${SEPARATOR}\s*)$`).test(beforeTail)
        ) {
            cleaned = stripEdgeDecorations(beforeTail);
        }
    }
    return cleaned;
}

/**
 * `repetition` at the start, followed by a separator or the end. A bare
 * space is not enough — the repetition may just start a longer real
 * name (`Harbor Lights Out` for the series `Harbor`).
 */
function stripLeadingRepetition(value: string, repetition: string): string {
    if (!repetition || value.length < repetition.length) return value;
    if (!equalsIgnoreCase(value.slice(0, repetition.length), repetition)) {
        return value;
    }
    const rest = value.slice(repetition.length);
    if (!rest.trim()) return '';
    const restTrimmed = rest.replace(/^\s+/, '');
    if (
        new RegExp(String.raw`^${SEPARATOR}`).test(restTrimmed) ||
        new RegExp(
            String.raw`^${EPISODE_CODE}(?=$|[\s)\]]|${SEPARATOR})`,
            'i'
        ).test(restTrimmed)
    ) {
        return stripEdgeDecorations(rest);
    }
    return value;
}

/** Leftover joiners at the edges after a decoration was cut. */
function stripEdgeDecorations(value: string): string {
    return value
        .replace(/^[\s\-–—:|·]+/, '')
        .replace(/[\s\-–—:|·]+$/, '')
        .trim();
}
