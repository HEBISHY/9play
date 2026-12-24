import {
    computed,
    DestroyRef,
    effect,
    inject,
    signal,
    untracked,
    type Signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
    epgProviderClockMs,
    type EpgItem,
    type EpgProgram,
} from '@iptvnator/shared/interfaces';
import type {
    EpgQueueService,
    FavoritesService,
} from '@iptvnator/portal/xtream/data-access';
import {
    epgProgramProgressPercent,
    pickAiringOrUpcomingEpgItem,
    toSharedEpgProgram,
} from '../portal-channels-list/epg-preview-program';
import {
    epgQueueEntryFor,
    xtreamCredentialsOf,
    type EpgRefreshContribution,
    type EpgRefreshParticipant,
} from '../portal-channels-list/epg-refresh-coordinator.service';
import type { EpgRefillLimiter } from '../portal-channels-list/epg-refill-limiter.service';
import type { XtreamFavoriteMarksService } from '../portal-channels-list/xtream-favorite-marks.service';
import { createLogger } from '@iptvnator/portal/shared/util';

type GridItem = Record<string, unknown>;
type Playlist = Parameters<typeof xtreamCredentialsOf>[0] & { id: string };
type Queue = Pick<
    EpgQueueService,
    'epgResult$' | 'enqueue' | 'getCached' | 'invalidate' | 'isResultFor'
>;

export interface XtreamLiveRootGridDeps {
    /** The paginated all-items slice the grid renders. */
    items: Signal<readonly GridItem[]>;
    /** True only while the all-items grid is actually on screen. */
    active: () => boolean;
    supportsEpg: () => boolean;
    playlist: Signal<Playlist | null | undefined>;
    offsetMinutes: () => number;
    /** Wall-clock tick, so a finished programme drops off the card. */
    nowMs: Signal<number>;
    /** Stream id of the channel playing now, or `null`. */
    playingId: () => number | null;
    queue: () => Queue;
    favorites: () => Pick<FavoritesService, 'getFavorites'>;
    toggleFavorite: (
        xtreamId: number,
        playlistId: string
    ) => Promise<boolean | undefined>;
    favoriteMarks: Pick<XtreamFavoriteMarksService, 'changes$' | 'notify'>;
    refill: Pick<EpgRefillLimiter, 'claim' | 'forgetExpired' | 'release'>;
    joinRefresh: (participant: EpgRefreshParticipant) => () => void;
}

function streamIdOf(item: GridItem): number {
    return Number(item['xtream_id']);
}

function queueEntry(item: GridItem, playlistId: string) {
    return epgQueueEntryFor(
        {
            xtream_id: streamIdOf(item),
            epg_channel_id: item['epg_channel_id'] as string | null | undefined,
            name: item['name'] as string | null | undefined,
            title: item['title'] as string | null | undefined,
        },
        playlistId
    );
}

/**
 * State behind the Xtream live all-items grid: the programme on air, the
 * playing channel and the favourite hearts, mapped onto the paginated
 * items the grid already renders.
 *
 * EPG comes from the same throttled queue and cache as the channel list,
 * requested only for the slice on screen and only while the grid is shown
 * — the queue is latest-wins, so asking from a hidden grid would steal the
 * visible set from the list. Unlike the list, a card names only the
 * programme actually on air: an upcoming or finished one reads as no
 * programme rather than as current information.
 */
export function createXtreamLiveRootGrid(deps: XtreamLiveRootGridDeps) {
    const logger = createLogger('XtreamLiveRootGrid');
    const destroyRef = inject(DestroyRef);
    const programs = signal<ReadonlyMap<number, EpgProgram>>(new Map());
    // Pending stream id -> deadline. The shared queue drops requests
    // silently (fetch failure, superseded enqueue, cooldown), so a
    // pending mark must expire on its own or the loading indicator
    // would stick forever; late results still apply when they land.
    const pending = signal<ReadonlyMap<number, number>>(new Map());
    const favoriteIds = signal<ReadonlySet<number>>(new Set());
    const favoritesReady = signal(false);
    const favoritesRevision = signal(0);

    let programsPlaylistId: string | null = null;
    let favoritesPlaylistId: string | null = null;
    let appliedOffset: number | null = null;
    let listeningToQueue = false;
    let leaveRefresh: (() => void) | undefined;

    const providerNowMs = () =>
        epgProviderClockMs(deps.nowMs(), deps.offsetMinutes());

    /** The programme on air in `items`, in card shape; never a stale one. */
    function currentProgram(items: readonly EpgItem[]): EpgProgram | null {
        const now = providerNowMs();
        const picked = pickAiringOrUpcomingEpgItem(items, now);
        if (!picked) return null;
        const program = toSharedEpgProgram(picked);
        return epgProgramProgressPercent(program, now) === null
            ? null
            : program;
    }

    function applyProgram(streamId: number, items: readonly EpgItem[]): void {
        const program = currentProgram(items);
        if (!program) return;
        programs.update((current) => new Map(current).set(streamId, program));
        deps.refill.release(deps.playlist()?.id, streamId);
    }

    const PENDING_TIMEOUT_MS = 60_000;

    function dropPending(streamId: number): void {
        if (!pending().has(streamId)) return;
        pending.update((current) => {
            const next = new Map(current);
            next.delete(streamId);
            return next;
        });
    }

    /** End loading for marks that expired or left the rendered slice. */
    function prunePending(items: readonly GridItem[]): void {
        const now = deps.nowMs();
        const visible = new Set(items.map(streamIdOf));
        pending.update((current) => {
            const next = new Map(
                [...current].filter(
                    ([streamId, deadline]) =>
                        deadline > now && visible.has(streamId)
                )
            );
            return next.size === current.size ? current : next;
        });
    }

    function listenToQueue(): void {
        if (listeningToQueue) return;
        listeningToQueue = true;
        deps.queue()
            .epgResult$.pipe(takeUntilDestroyed(destroyRef))
            .subscribe((result) => {
                const playlist = deps.playlist();
                if (
                    !playlist ||
                    !deps
                        .queue()
                        .isResultFor(result, xtreamCredentialsOf(playlist))
                )
                    return;
                dropPending(result.streamId);
                if (deps.supportsEpg())
                    applyProgram(result.streamId, result.items);
            });
        leaveRefresh = deps.joinRefresh(collectRefresh);
    }

    /**
     * On-screen channels whose guide must be fetched: no cache, or a cached
     * guide that has run out (dropped and refilled under the same rate
     * limit the channel list uses). A cached empty or upcoming-only guide
     * is left alone until it can name a programme on air. Cached current
     * programmes are applied on the way through.
     */
    function staleItems(items: readonly GridItem[]): GridItem[] {
        const playlist = deps.playlist();
        if (!playlist) return [];
        const credentials = xtreamCredentialsOf(playlist);
        const queue = deps.queue();
        const stale: GridItem[] = [];
        for (const item of items) {
            const streamId = streamIdOf(item);
            if (!Number.isFinite(streamId) || streamId <= 0) continue;
            const shown = programs().get(streamId);
            if (
                shown &&
                epgProgramProgressPercent(shown, providerNowMs()) !== null
            )
                continue;
            const cached = queue.getCached(streamId, credentials);
            if (cached === null) {
                stale.push(item);
                continue;
            }
            if (cached.length === 0) continue;
            if (currentProgram(cached)) {
                applyProgram(streamId, cached);
                continue;
            }
            if (pickAiringOrUpcomingEpgItem(cached, providerNowMs())) continue; // Upcoming only: nothing current to name yet.
            if (!deps.refill.claim(playlist.id, streamId, Date.now())) continue;
            queue.invalidate(streamId);
            stale.push(item);
        }
        return stale;
    }

    function markPending(items: readonly GridItem[]): void {
        const deadline = deps.nowMs() + PENDING_TIMEOUT_MS;
        pending.update(
            (current) =>
                new Map([
                    ...current,
                    ...items.map(
                        (item) => [streamIdOf(item), deadline] as const
                    ),
                ])
        );
    }

    function requestEpg(items: readonly GridItem[]): void {
        const playlist = deps.playlist();
        if (!playlist || items.length === 0) return;
        listenToQueue();
        const wanted = staleItems(items);
        if (wanted.length === 0) return;
        markPending(wanted);
        deps.queue()
            .enqueue(
                wanted.map((item) => queueEntry(item, playlist.id)),
                new Set(items.map(streamIdOf)),
                xtreamCredentialsOf(playlist)
            )
            .catch((error) => {
                // An Xtream failure carries the stream URL, which is built
                // out of the username and password.
                logger.warn('Grid EPG enqueue failed', error);
                wanted.forEach((item) => dropPending(streamIdOf(item)));
            });
    }

    /** Shared refresh tick: re-pick from cache, refill what ran out. */
    function collectRefresh(): EpgRefreshContribution | null {
        if (!deps.active() || !deps.supportsEpg()) return null;
        const playlist = deps.playlist();
        const items = deps.items();
        if (!playlist || items.length === 0) return null;
        const stale = staleItems(items);
        deps.refill.forgetExpired(Date.now());
        if (stale.length === 0) return null;
        markPending(stale);
        return {
            playlistId: playlist.id,
            credentials: xtreamCredentialsOf(playlist),
            visibleStreamIds: items.map(streamIdOf),
            staleEntries: stale.map((item) => queueEntry(item, playlist.id)),
        };
    }

    effect(() => {
        const active = deps.active();
        const supportsEpg = deps.supportsEpg();
        const playlist = deps.playlist();
        const items = deps.items();
        const offset = deps.offsetMinutes();
        untracked(() => {
            if (playlist?.id !== programsPlaylistId) {
                programsPlaylistId = playlist?.id ?? null;
                programs.set(new Map());
                pending.set(new Map());
            }
            if (appliedOffset !== null && appliedOffset !== offset) {
                // "Now" moved in the provider clock: re-pick every card.
                programs.set(new Map());
                pending.set(new Map());
            }
            appliedOffset = offset;
            if (!active || !supportsEpg) {
                // Leaving the grid (or turning EPG off) ends loading:
                // the queue is latest-wins, so marks left behind would
                // never be answered. Returning re-requests what is stale.
                if (pending().size > 0) pending.set(new Map());
                return;
            }
            prunePending(items);
            requestEpg(items);
        });
    });

    effect(() => {
        const active = deps.active();
        const playlist = deps.playlist();
        favoritesRevision();
        untracked(() => {
            if (!active || !playlist) return;
            if (favoritesPlaylistId === playlist.id) return;
            favoritesPlaylistId = playlist.id;
            favoritesReady.set(false);
            favoriteIds.set(new Set());
            deps.favorites()
                .getFavorites(playlist.id)
                .pipe(takeUntilDestroyed(destroyRef))
                .subscribe({
                    next: (favorites) => {
                        if (deps.playlist()?.id !== playlist.id) return;
                        favoriteIds.set(
                            new Set(
                                favorites
                                    .filter((fav) => fav.type === 'live')
                                    .map((fav) => Number(fav.xtream_id))
                            )
                        );
                        favoritesReady.set(true);
                    },
                    error: () => {
                        if (deps.playlist()?.id === playlist.id)
                            favoritesPlaylistId = null;
                    },
                });
        });
    });

    deps.favoriteMarks.changes$
        .pipe(takeUntilDestroyed(destroyRef))
        .subscribe((change) => {
            if (
                change.playlistId !== deps.playlist()?.id ||
                !favoritesReady() ||
                !change.key.startsWith('live:')
            )
                return;
            const streamId = Number(change.key.slice('live:'.length));
            favoriteIds.update((current) => {
                const next = new Set(current);
                if (change.isFavorite) next.add(streamId);
                else next.delete(streamId);
                return next;
            });
        });

    const onFavoritesChanged = () => {
        favoritesPlaylistId = null;
        favoritesRevision.update((value) => value + 1);
    };
    window.addEventListener('iptvnator-favorites-changed', onFavoritesChanged);
    destroyRef.onDestroy(() => {
        window.removeEventListener(
            'iptvnator-favorites-changed',
            onFavoritesChanged
        );
        leaveRefresh?.();
    });

    const items = computed<GridItem[]>(() => {
        const showEpg = deps.supportsEpg();
        const now = providerNowMs();
        const playingId = deps.playingId();
        const favorites = favoriteIds();
        const shown = programs();
        return deps.items().map((item) => {
            const streamId = streamIdOf(item);
            const program = showEpg ? shown.get(streamId) : undefined;
            const progress = program
                ? epgProgramProgressPercent(program, now)
                : null;
            return {
                ...item,
                epgProgram: progress === null ? undefined : program,
                epgProgress: progress ?? 0,
                isPlaying: playingId !== null && streamId === playingId,
                isFavorite: favorites.has(streamId),
            };
        });
    });

    return {
        items,
        epgLoading: computed(
            () =>
                deps.supportsEpg() &&
                [...pending().values()].some(
                    (deadline) => deadline > deps.nowMs()
                )
        ),
        favoritesReady: favoritesReady.asReadonly(),
        async toggleFavorite(item: GridItem): Promise<void> {
            const playlist = deps.playlist();
            const streamId = streamIdOf(item);
            if (!playlist || !favoritesReady() || !(streamId > 0)) return;
            const result = await deps.toggleFavorite(streamId, playlist.id);
            if (result === undefined) return;
            if (deps.playlist()?.id === playlist.id) {
                favoriteIds.update((current) => {
                    const next = new Set(current);
                    if (result) next.add(streamId);
                    else next.delete(streamId);
                    return next;
                });
            }
            deps.favoriteMarks.notify({
                playlistId: playlist.id,
                key: `live:${streamId}`,
                isFavorite: result,
            });
        },
    };
}
