/**
 * Channel quality variants: providers often list the same channel several
 * times, once per quality (SD/HD/FHD/4K). Grouping removes ONLY the quality
 * marker from the folded name, so the channel number and edition stay part
 * of the identity: beIN Sports 1 never groups with beIN Sports 2, and
 * ON Sport MAX never groups with plain ON Sport.
 */

export type ChannelQualityLabel = '4K' | 'FHD' | 'HD' | 'SD';

export interface ChannelQualityVariant<T> {
    readonly item: T;
    /** Null for the copy that carries no quality marker in its name. */
    readonly label: ChannelQualityLabel | null;
}

interface QualityChannelLike {
    readonly xtream_id: number;
    readonly name?: string | null;
    readonly title?: string | null;
}

const QUALITY_TOKENS: Readonly<Record<string, ChannelQualityLabel>> = {
    '4k': '4K',
    uhd: '4K',
    '2160': '4K',
    '2160p': '4K',
    fhd: 'FHD',
    '1080': 'FHD',
    '1080p': 'FHD',
    hd: 'HD',
    '720': 'HD',
    '720p': 'HD',
    sd: 'SD',
    '576': 'SD',
    '576p': 'SD',
    '480': 'SD',
    '480p': 'SD',
    '360': 'SD',
    '360p': 'SD',
};

/** Menu order: highest first, the unmarked copy before SD. */
const MENU_ORDER: readonly (ChannelQualityLabel | null)[] = [
    '4K',
    'FHD',
    'HD',
    null,
    'SD',
];

/** Opening preference when the user has not chosen: HD first, SD last. */
const DEFAULT_ORDER: readonly (ChannelQualityLabel | null)[] = [
    'HD',
    'FHD',
    '4K',
    null,
    'SD',
];

export function foldChannelName(value: string): string {
    return value
        .replace(/[\u0660-\u0669]/g, (d) =>
            String(d.charCodeAt(0) - 0x0660)
        )
        .replace(/[\u06f0-\u06f9]/g, (d) =>
            String(d.charCodeAt(0) - 0x06f0)
        )
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ')
        .trim();
}

function nameTokens(item: QualityChannelLike): string[] {
    const name = item.name?.trim() || item.title?.trim() || '';
    const tokens: string[] = [];
    for (const raw of foldChannelName(name).split(' ').filter(Boolean)) {
        // "1hd" / "hd1" are the same identity+quality as "1 hd".
        const attached = /^(\d+)(4k|fhd|hd|sd)$/.exec(raw);
        const prefixed = /^(4k|fhd|hd|sd)(\d+)$/.exec(raw);
        if (attached) tokens.push(attached[1], attached[2]);
        else if (prefixed) tokens.push(prefixed[1], prefixed[2]);
        else tokens.push(raw);
    }
    // "01" and "1" are the same channel number.
    return tokens.map((token) =>
        /^\d+$/.test(token) ? String(Number(token)) : token
    );
}

/** The quality marker in the channel name, or null when unmarked. */
export function channelQualityLabel(
    item: QualityChannelLike
): ChannelQualityLabel | null {
    const tokens = nameTokens(item);
    // "full hd" is FHD, not HD.
    for (let i = 0; i + 1 < tokens.length; i++) {
        if (tokens[i] === 'full' && tokens[i + 1] === 'hd') return 'FHD';
    }
    let best: ChannelQualityLabel | null = null;
    for (const token of tokens) {
        const label = QUALITY_TOKENS[token];
        if (
            label &&
            (best === null ||
                MENU_ORDER.indexOf(label) < MENU_ORDER.indexOf(best))
        ) {
            best = label;
        }
    }
    return best;
}

/** Identity of the channel with only the quality marker removed. */
export function channelQualityBaseKey(item: QualityChannelLike): string {
    const tokens = nameTokens(item);
    const kept: string[] = [];
    for (let i = 0; i < tokens.length; i++) {
        if (tokens[i] === 'full' && tokens[i + 1] === 'hd') {
            i++;
            continue;
        }
        if (QUALITY_TOKENS[tokens[i]]) continue;
        // Providers mix "Sport"/"Sports" across quality copies.
        kept.push(tokens[i] === 'sports' ? 'sport' : tokens[i]);
    }
    return kept.join(' ');
}

/**
 * Every copy of `current` in the catalog, one per quality, in menu order.
 * The current copy wins its quality slot so the playing stream is the one
 * marked selected even when the provider lists duplicates.
 */
export function channelQualityVariants<T extends QualityChannelLike>(
    catalog: readonly T[],
    current: T
): ChannelQualityVariant<T>[] {
    const baseKey = channelQualityBaseKey(current);
    if (!baseKey) return [{ item: current, label: channelQualityLabel(current) }];
    const byLabel = new Map<ChannelQualityLabel | null, T>();
    for (const item of catalog) {
        if (channelQualityBaseKey(item) !== baseKey) continue;
        const label = channelQualityLabel(item);
        if (!byLabel.has(label)) byLabel.set(label, item);
    }
    byLabel.set(channelQualityLabel(current), current);
    return MENU_ORDER.filter((label) => byLabel.has(label)).map((label) => ({
        item: byLabel.get(label) as T,
        label,
    }));
}

/**
 * The copy to open: the user's saved quality when it still exists,
 * otherwise HD, then FHD, 4K, the unmarked copy, and SD only as a last
 * resort.
 */
export function preferredChannelQualityVariant<T extends QualityChannelLike>(
    catalog: readonly T[],
    current: T,
    savedLabel: ChannelQualityLabel | 'NONE' | null | undefined
): ChannelQualityVariant<T> {
    const variants = channelQualityVariants(catalog, current);
    if (savedLabel) {
        const wanted = savedLabel === 'NONE' ? null : savedLabel;
        const saved = variants.find((variant) => variant.label === wanted);
        if (saved) return saved;
    }
    for (const label of DEFAULT_ORDER) {
        const match = variants.find((variant) => variant.label === label);
        if (match) return match;
    }
    return variants[0];
}
