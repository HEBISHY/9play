import {
    cleanEpisodeTitle,
    type ResolvedPortalPlayback,
} from '@iptvnator/shared/interfaces';
export interface SeriesEpisodeMetadata {
    label: string;
    seasonNumber: number;
    episodeNumber: number;
    title?: string;
}

export interface SeriesPlaybackNavigation {
    canPrevious: boolean;
    canNext: boolean;
    autoplayEnabled: boolean;
}

export interface SeriesPlaybackEpisodeState<TEpisode> {
    seasonKey: string;
    seasonNumber: number;
    episodeNumber: number;
    episode: TEpisode;
    previous: TEpisode | null;
    next: TEpisode | null;
}

export interface SeriesPlaybackEpisodeLike {
    seasonUnknown?: boolean;
    id: string | number;
    season?: string | number;
    episode_num?: string | number;
    title?: string;
}

export interface ResolveSeriesPlaybackEpisodeStateOptions<
    TEpisode extends SeriesPlaybackEpisodeLike,
> {
    episodesBySeason: Record<string, readonly TEpisode[]> | null | undefined;
    currentEpisodeId: string | number | null | undefined;
    fallbackSeasonNumber?: number;
    fallbackEpisodeNumber?: number;
}

export function formatSeriesEpisodeLabel(
    seasonNumber: number,
    episodeNumber: number,
    seasonUnknown = false
): string {
    return `${seasonUnknown ? '' : `S${padSeriesNumber(seasonNumber)}`}E${padSeriesNumber(episodeNumber)}`;
}

/** The episode state of an inline playback, when it plays an episode of these seasons. */
export function inlineSeriesEpisodeState<
    TEpisode extends SeriesPlaybackEpisodeLike,
>(
    playback: ResolvedPortalPlayback | null,
    episodesBySeason: ResolveSeriesPlaybackEpisodeStateOptions<TEpisode>['episodesBySeason']
): SeriesPlaybackEpisodeState<TEpisode> | null {
    const info = playback?.contentInfo;
    if (
        !episodesBySeason ||
        info?.contentType !== 'episode' ||
        info.contentXtreamId === undefined
    ) {
        return null;
    }
    return resolveSeriesPlaybackEpisodeState({
        episodesBySeason,
        currentEpisodeId: info.contentXtreamId,
        fallbackSeasonNumber: info.seasonNumber,
        fallbackEpisodeNumber: info.episodeNumber,
    });
}

export function resolveSeriesPlaybackEpisodeState<
    TEpisode extends SeriesPlaybackEpisodeLike,
>({
    episodesBySeason,
    currentEpisodeId,
    fallbackSeasonNumber,
    fallbackEpisodeNumber,
}: ResolveSeriesPlaybackEpisodeStateOptions<TEpisode>): SeriesPlaybackEpisodeState<TEpisode> | null {
    if (
        !episodesBySeason ||
        currentEpisodeId === null ||
        currentEpisodeId === undefined
    ) {
        return null;
    }

    for (const [seasonKey, episodes] of Object.entries(episodesBySeason)) {
        const episodeIndex = episodes.findIndex(
            (episode) => Number(episode.id) === Number(currentEpisodeId)
        );
        if (episodeIndex < 0) {
            continue;
        }

        const episode = episodes[episodeIndex];
        const seasonNumber =
            Number(episode.season) ||
            Number(seasonKey) ||
            fallbackSeasonNumber ||
            0;
        const episodeNumber =
            Number(episode.episode_num) ||
            fallbackEpisodeNumber ||
            episodeIndex + 1;

        return {
            seasonKey,
            seasonNumber,
            episodeNumber,
            episode,
            previous: episodes[episodeIndex - 1] ?? null,
            next: episodes[episodeIndex + 1] ?? null,
        };
    }

    return null;
}

export function getSeriesEpisodeMetadata<
    TEpisode extends SeriesPlaybackEpisodeLike,
>(
    state: SeriesPlaybackEpisodeState<TEpisode> | null,
    seriesTitle?: string | null
): SeriesEpisodeMetadata | null {
    if (!state) {
        return null;
    }

    return {
        label: formatSeriesEpisodeLabel(
            state.seasonNumber,
            state.episodeNumber,
            state.episode.seasonUnknown
        ),
        seasonNumber: state.seasonNumber,
        episodeNumber: state.episodeNumber,
        // Cleaned: the label beside it already says SxxEyy, and the raw
        // provider title repeats the series name, the code and often a
        // literal `undefined` for a missing name. Empty means the player
        // shows the label alone.
        title: cleanEpisodeTitle(state.episode.title, seriesTitle) || undefined,
    };
}

/**
 * "S04E05 - The Arena", or the label alone when the provider had no
 * episode name. Cleaned at the surface too: a host may pass the raw
 * provider title, which repeats the series name and code the header
 * and label already show (and may end in a literal `undefined`).
 */
export function formatSeriesEpisodeMetadataText(
    metadata: SeriesEpisodeMetadata | null,
    seriesTitle?: string | null
): string {
    if (!metadata) return '';
    const episodeTitle = cleanEpisodeTitle(metadata.title, seriesTitle);
    return episodeTitle
        ? `${metadata.label} - ${episodeTitle}`
        : metadata.label;
}

export function getSeriesPlaybackNavigation(
    state: SeriesPlaybackEpisodeState<unknown> | null,
    autoplayEnabled = true
): SeriesPlaybackNavigation | null {
    if (!state) {
        return null;
    }

    return {
        canPrevious: Boolean(state.previous),
        canNext: Boolean(state.next),
        autoplayEnabled,
    };
}

function padSeriesNumber(value: number): string {
    const normalized = Number.isFinite(value) && value > 0 ? value : 0;
    return String(normalized).padStart(2, '0');
}
