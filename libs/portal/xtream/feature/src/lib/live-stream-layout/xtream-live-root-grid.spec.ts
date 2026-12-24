import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import type { EpgItem } from '@iptvnator/shared/interfaces';
import { createXtreamLiveRootGrid } from './xtream-live-root-grid';

const NOW = Date.parse('2026-04-05T12:00:00.000Z');
const HOUR = 3600_000;

function program(title: string, fromMs: number, toMs: number): EpgItem {
    const start = new Date(fromMs).toISOString();
    const stop = new Date(toMs).toISOString();
    return {
        id: title,
        epg_id: `epg-${title}`,
        title,
        lang: 'en',
        start,
        end: stop,
        stop,
        description: '',
        channel_id: 'synthetic',
        start_timestamp: String(Math.floor(fromMs / 1000)),
        stop_timestamp: String(Math.floor(toMs / 1000)),
    };
}

const current = program('Midday bulletin', NOW - HOUR / 2, NOW + HOUR / 2);
const ended = program('Morning bulletin', NOW - 2 * HOUR, NOW - HOUR);
const upcoming = program('Evening bulletin', NOW + HOUR, NOW + 2 * HOUR);

describe('createXtreamLiveRootGrid', () => {
    function setup(
        overrides: {
            active?: boolean;
            supportsEpg?: boolean;
            cached?: Map<number, EpgItem[]>;
            enqueue?: jest.Mock;
        } = {}
    ) {
        const cached = overrides.cached ?? new Map<number, EpgItem[]>();
        const results = new Subject<{
            streamId: number;
            items: EpgItem[];
            ownerKey: string | null;
        }>();
        const queue = {
            epgResult$: results.asObservable(),
            getCached: jest.fn((streamId: number) =>
                cached.has(streamId) ? cached.get(streamId) : null
            ),
            enqueue: overrides.enqueue ?? jest.fn(async () => undefined),
            invalidate: jest.fn(),
            isResultFor: jest.fn(() => true),
        };
        const queueGetter = jest.fn(() => queue);
        const favorites = {
            getFavorites: jest.fn(() =>
                of([
                    {
                        type: 'live',
                        xtream_id: 102,
                    },
                    { type: 'movie', xtream_id: 101 },
                ])
            ),
        };
        const toggleFavorite = jest.fn(async () => true);
        const marks = {
            changes$: new Subject<{
                playlistId: string;
                key: string;
                isFavorite: boolean;
            }>(),
            notify: jest.fn(),
        };
        const refill = {
            claim: jest.fn(() => true),
            forgetExpired: jest.fn(),
            release: jest.fn(),
        };
        const joinRefresh = jest.fn(() => () => undefined);
        const nowMs = signal(NOW);
        const active = signal(overrides.active ?? true);
        const playingId = signal<number | null>(101);

        const grid = TestBed.runInInjectionContext(() =>
            createXtreamLiveRootGrid({
                items: signal([
                    { xtream_id: 101, name: 'Aurora News' },
                    { xtream_id: 102, name: 'Civic One' },
                ]),
                active,
                supportsEpg: () => overrides.supportsEpg ?? true,
                playlist: signal({
                    id: 'playlist-1',
                    serverUrl: 'https://example.com',
                    username: 'demo',
                    password: 'demo',
                }),
                offsetMinutes: () => 0,
                nowMs,
                playingId,
                queue: queueGetter,
                favorites: () => favorites as never,
                toggleFavorite,
                favoriteMarks: marks as never,
                refill,
                joinRefresh: joinRefresh as never,
            })
        );
        TestBed.flushEffects();
        return {
            grid,
            queue,
            queueGetter,
            results,
            favorites,
            toggleFavorite,
            marks,
            refill,
            nowMs,
            active,
            playingId,
        };
    }

    it('maps the current programme, playing channel and favourites onto the items', () => {
        const { grid, queue } = setup({
            cached: new Map([[101, [ended, current, upcoming]]]),
        });

        // 102 has no cache, so only it is queued; 101 answers from cache.
        expect(queue.enqueue).toHaveBeenCalledTimes(1);
        expect(queue.enqueue.mock.calls[0][0]).toEqual([
            expect.objectContaining({ streamId: 102 }),
        ]);
        expect(grid.epgLoading()).toBe(true);

        const [first, second] = grid.items();
        expect(first['epgProgram']).toMatchObject({
            title: 'Midday bulletin',
        });
        expect(first['epgProgress']).toBeCloseTo(50);
        expect(first['isPlaying']).toBe(true);
        expect(first['isFavorite']).toBe(false);
        expect(second['epgProgram']).toBeUndefined();
        expect(second['isPlaying']).toBe(false);
        expect(second['isFavorite']).toBe(true);
        expect(grid.favoritesReady()).toBe(true);
    });

    it('applies a queued result when it arrives', () => {
        const { grid, results } = setup();
        expect(grid.items()[0]['epgProgram']).toBeUndefined();

        results.next({ streamId: 101, items: [current], ownerKey: null });

        expect(grid.items()[0]['epgProgram']).toMatchObject({
            title: 'Midday bulletin',
        });
    });

    it('asks for nothing and shows no programme when EPG is off', () => {
        const { grid, queueGetter } = setup({
            supportsEpg: false,
            cached: new Map([[101, [current]]]),
        });

        expect(queueGetter).not.toHaveBeenCalled();
        expect(grid.items()[0]['epgProgram']).toBeUndefined();
        expect(grid.epgLoading()).toBe(false);
        // Playing and favourite state do not depend on the guide.
        expect(grid.items()[0]['isPlaying']).toBe(true);
        expect(grid.items()[1]['isFavorite']).toBe(true);
    });

    it('shows nothing for a channel the provider has no guide for', () => {
        const { grid, queue } = setup({
            cached: new Map([
                [101, []],
                [102, []],
            ]),
        });

        expect(queue.enqueue).not.toHaveBeenCalled();
        expect(grid.items().every((item) => !item['epgProgram'])).toBe(true);
        expect(grid.epgLoading()).toBe(false);
    });

    it('never names an ended or upcoming programme as current', () => {
        const { grid, queue, refill } = setup({
            cached: new Map([
                [101, [ended]],
                [102, [upcoming]],
            ]),
        });

        expect(grid.items().every((item) => !item['epgProgram'])).toBe(true);
        // The exhausted guide is refilled once; the upcoming-only guide is
        // left alone until its programme starts.
        expect(refill.claim).toHaveBeenCalledWith(
            'playlist-1',
            101,
            expect.any(Number)
        );
        expect(queue.invalidate).toHaveBeenCalledWith(101);
        expect(queue.enqueue.mock.calls[0][0]).toEqual([
            expect.objectContaining({ streamId: 101 }),
        ]);
    });

    it('drops the programme from the card once it ends', () => {
        const { grid, nowMs } = setup({
            cached: new Map([
                [101, [current]],
                [102, []],
            ]),
        });
        expect(grid.items()[0]['epgProgram']).toBeDefined();

        nowMs.set(NOW + HOUR);

        expect(grid.items()[0]['epgProgram']).toBeUndefined();
        expect(grid.items()[0]['epgProgress']).toBe(0);
    });

    it('does not touch the shared queue while the grid is hidden', () => {
        const { queueGetter, favorites } = setup({ active: false });

        expect(queueGetter).not.toHaveBeenCalled();
        expect(favorites.getFavorites).not.toHaveBeenCalled();
    });

    it('toggles a favourite through the store and relays the mark', async () => {
        const { grid, toggleFavorite, marks } = setup({
            cached: new Map([
                [101, []],
                [102, []],
            ]),
        });
        expect(grid.items()[0]['isFavorite']).toBe(false);

        await grid.toggleFavorite(grid.items()[0]);

        expect(toggleFavorite).toHaveBeenCalledWith(101, 'playlist-1');
        expect(grid.items()[0]['isFavorite']).toBe(true);
        expect(marks.notify).toHaveBeenCalledWith({
            playlistId: 'playlist-1',
            key: 'live:101',
            isFavorite: true,
        });
    });

    it('follows favourite marks toggled in the channel list', () => {
        const { grid, marks } = setup({
            cached: new Map([
                [101, []],
                [102, []],
            ]),
        });

        marks.changes$.next({
            playlistId: 'playlist-1',
            key: 'live:101',
            isFavorite: true,
        });
        expect(grid.items()[0]['isFavorite']).toBe(true);

        marks.changes$.next({
            playlistId: 'other-playlist',
            key: 'live:102',
            isFavorite: false,
        });
        expect(grid.items()[1]['isFavorite']).toBe(true);
    });

    it('ends loading when the queue silently drops the request (failure/timeout)', () => {
        const { grid, nowMs } = setup();
        expect(grid.epgLoading()).toBe(true);

        // No result ever arrives: the mark expires on its own.
        nowMs.set(NOW + 61_000);
        expect(grid.epgLoading()).toBe(false);
    });

    it('ends loading when enqueue rejects', async () => {
        const { grid } = setup({
            enqueue: jest.fn(async () => {
                throw new Error('provider down');
            }),
        });
        await Promise.resolve();
        await Promise.resolve();
        expect(grid.epgLoading()).toBe(false);
    });

    it('ends loading when leaving the grid and re-requests on return', () => {
        const { grid, queue, active } = setup();
        expect(grid.epgLoading()).toBe(true);
        expect(queue.enqueue).toHaveBeenCalledTimes(1);

        active.set(false);
        TestBed.flushEffects();
        expect(grid.epgLoading()).toBe(false);

        active.set(true);
        TestBed.flushEffects();
        expect(queue.enqueue).toHaveBeenCalledTimes(2);
        expect(grid.epgLoading()).toBe(true);
    });
});
