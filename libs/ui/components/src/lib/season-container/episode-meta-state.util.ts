import { XtreamSerieEpisode } from '@iptvnator/shared/interfaces';
import { resolveEpisodeInfo } from './season-watch-toggle.util';

/**
 * How the selected season's episodes render:
 * - `loading`: metadata is still on its way — skeleton rows at final height;
 * - `full`: the one unified row for every episode (a missing still falls
 *   back to a poster crop, a missing plot leaves its line out). There is
 *   no second, thumbnail-less form for seasons without stills.
 */
export type EpisodeMetaState = 'loading' | 'full';

export interface EpisodeStillContext {
    /**
     * False when every episode of the season repeats one image: providers
     * often send the series poster as each episode's picture.
     */
    readonly distinctStills: boolean;
    /** Series poster and season cover: a "still" equal to either is none. */
    readonly posterUrls: readonly (string | null | undefined)[];
}

/** The episode's own still, or null when it has none worth showing. */
export function usableStillUrl(
    episode: XtreamSerieEpisode,
    context: EpisodeStillContext
): string | null {
    const image = resolveEpisodeInfo(episode)?.movie_image?.trim();
    if (!image || !context.distinctStills) {
        return null;
    }
    return context.posterUrls.some((poster) => poster?.trim() === image)
        ? null
        : image;
}

function hasPlot(episode: XtreamSerieEpisode): boolean {
    return !!resolveEpisodeInfo(episode)?.plot?.trim();
}

export interface EpisodeLoadingState {
    /** The provider's season or episode list is still on its way. */
    readonly list: boolean;
    /** A TMDB lookup that could still fill the episodes is outstanding. */
    readonly metadata: boolean;
}

/**
 * Decided from the data, never from timing alone: `loading` while the
 * provider list is outstanding, and while metadata that could still give
 * the rows real stills/plots is outstanding for a season that has
 * neither. A season the provider already describes renders at once; the
 * metadata then lands in place. Once settled, every season renders the
 * same unified rows, poster crops standing in for missing stills.
 */
export function resolveEpisodeMetaState(
    episodes: readonly XtreamSerieEpisode[],
    loading: EpisodeLoadingState,
    context: EpisodeStillContext
): EpisodeMetaState {
    if (loading.list) {
        return 'loading';
    }
    if (episodes.length === 0) {
        return 'full';
    }
    const undescribed = episodes.every(
        (episode) => !hasPlot(episode) && !usableStillUrl(episode, context)
    );
    return undescribed && loading.metadata ? 'loading' : 'full';
}
