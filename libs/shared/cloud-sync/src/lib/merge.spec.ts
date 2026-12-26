import { mergeVaultPayloads, WATCH_HISTORY_CAP } from './merge';
import { VaultPayload } from './payload';

describe('mergeVaultPayloads', () => {
    it('unions favorites and playlists by id without duplicates', () => {
        const local: VaultPayload = {
            favorites: [
                { id: 'a', updatedAt: 1 },
                { id: 'b', updatedAt: 1 },
            ],
            playlists: [{ id: 'p1', name: 'Old', items: ['a'], updatedAt: 1 }],
        };
        const remote: VaultPayload = {
            favorites: [
                { id: 'b', updatedAt: 2, note: 'newer' },
                { id: 'c', updatedAt: 1 },
            ],
            playlists: [
                { id: 'p1', name: 'New', items: ['b'], updatedAt: 5 },
                { id: 'p2', items: [] },
            ],
        };
        const { merged, conflicts } = mergeVaultPayloads(local, remote);
        expect(conflicts).toEqual([]);
        expect(merged.favorites?.map((f) => f.id).sort()).toEqual([
            'a',
            'b',
            'c',
        ]);
        expect(merged.favorites?.find((f) => f.id === 'b')?.['note']).toBe(
            'newer'
        );
        expect(merged.playlists).toHaveLength(2);
        const p1 = merged.playlists?.find((p) => p.id === 'p1');
        expect(p1?.name).toBe('New');
        expect(p1?.items?.sort()).toEqual(['a', 'b']);
    });

    it('keeps newest watch progress and last selections', () => {
        const { merged } = mergeVaultPayloads(
            {
                watchProgress: { x: { updatedAt: 10, positionSec: 5 } },
                lastSection: { value: 'live', updatedAt: 10 },
                lastCategory: { value: 'news', updatedAt: 30 },
            },
            {
                watchProgress: {
                    x: { updatedAt: 20, positionSec: 9 },
                    y: { updatedAt: 1, positionSec: 1 },
                },
                lastSection: { value: 'movies', updatedAt: 20 },
                lastCategory: { value: 'sports', updatedAt: 5 },
            }
        );
        expect(merged.watchProgress?.['x']?.['positionSec']).toBe(9);
        expect(merged.watchProgress?.['y']?.['positionSec']).toBe(1);
        expect(merged.lastSection?.value).toBe('movies');
        expect(merged.lastCategory?.value).toBe('news');
    });

    it('unions history sorted by time and caps it', () => {
        const many = Array.from({ length: WATCH_HISTORY_CAP + 10 }, (_, i) => ({
            id: `item-${i}`,
            watchedAt: i,
        }));
        const { merged } = mergeVaultPayloads(
            { watchHistory: many },
            {
                watchHistory: [
                    { id: 'item-0', watchedAt: 0 },
                    { id: 'late', watchedAt: 999_999 },
                ],
            }
        );
        expect(merged.watchHistory).toHaveLength(WATCH_HISTORY_CAP);
        expect(merged.watchHistory?.at(-1)?.id).toBe('late');
        const times = merged.watchHistory?.map((e) => e.watchedAt) ?? [];
        expect(times).toEqual([...times].sort((a, b) => a - b));
    });

    it('reports hidden/locked/kids differences as conflicts, keeping local', () => {
        const { merged, conflicts } = mergeVaultPayloads(
            {
                hiddenCategories: ['a'],
                lockedCategories: ['x'],
                kidsFlag: false,
            },
            {
                hiddenCategories: ['a', 'b'],
                lockedCategories: ['x'],
                kidsFlag: true,
            }
        );
        expect(conflicts.map((c) => c.field).sort()).toEqual([
            'hiddenCategories',
            'kidsFlag',
        ]);
        expect(merged.hiddenCategories).toEqual(['a']);
        expect(merged.lockedCategories).toEqual(['x']);
        expect(merged.kidsFlag).toBe(false);
        const kids = conflicts.find((c) => c.field === 'kidsFlag');
        expect(kids).toEqual({ field: 'kidsFlag', local: false, remote: true });
    });

    it('same category sets in different order are not a conflict', () => {
        const { merged, conflicts } = mergeVaultPayloads(
            { hiddenCategories: ['a', 'b'], kidsFlag: true },
            { hiddenCategories: ['b', 'a'], kidsFlag: true }
        );
        expect(conflicts).toEqual([]);
        expect(merged.hiddenCategories).toEqual(['a', 'b']);
    });

    it('empty payloads merge to an empty payload', () => {
        expect(mergeVaultPayloads({}, {})).toEqual({
            merged: {},
            conflicts: [],
        });
    });
});
