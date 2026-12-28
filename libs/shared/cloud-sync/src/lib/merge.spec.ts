import { mergeVaultPayloads, WATCH_HISTORY_CAP } from './merge';
import { VaultPayload } from './payload';

describe('mergeVaultPayloads', () => {
    it('unions favorites by id without duplicates', () => {
        const local: VaultPayload = {
            favorites: [
                { id: 'a', updatedAt: 1 },
                { id: 'b', updatedAt: 1 },
            ],
        };
        const remote: VaultPayload = {
            favorites: [
                { id: 'b', updatedAt: 2, note: 'newer' },
                { id: 'c', updatedAt: 1 },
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
    });

    it('keeps newest watch progress', () => {
        const { merged } = mergeVaultPayloads(
            {
                watchProgress: { x: { updatedAt: 10, positionSec: 5 } },
            },
            {
                watchProgress: {
                    x: { updatedAt: 20, positionSec: 9 },
                    y: { updatedAt: 1, positionSec: 1 },
                },
            }
        );
        expect(merged.watchProgress?.['x']?.['positionSec']).toBe(9);
        expect(merged.watchProgress?.['y']?.['positionSec']).toBe(1);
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

    it('keeps one history entry per item, newest watchedAt wins', () => {
        const { merged } = mergeVaultPayloads(
            {
                watchHistory: [
                    { id: 'movie:101', watchedAt: 100 },
                    { id: 'movie:102', watchedAt: 300 },
                ],
            },
            {
                watchHistory: [
                    { id: 'movie:101', watchedAt: 200 },
                    { id: 'movie:101', watchedAt: 50 },
                ],
            }
        );
        expect(merged.watchHistory).toEqual([
            { id: 'movie:101', watchedAt: 200 },
            { id: 'movie:102', watchedAt: 300 },
        ]);
    });

    it('reports hidden/locked differences as conflicts, keeping local', () => {
        const { merged, conflicts } = mergeVaultPayloads(
            {
                hiddenCategories: ['a'],
                lockedCategories: ['x'],
            },
            {
                hiddenCategories: ['a', 'b'],
                lockedCategories: ['x', 'y'],
            }
        );
        expect(conflicts.map((c) => c.field).sort()).toEqual([
            'hiddenCategories',
            'lockedCategories',
        ]);
        expect(merged.hiddenCategories).toEqual(['a']);
        expect(merged.lockedCategories).toEqual(['x']);
        expect(conflicts.find((c) => c.field === 'hiddenCategories')).toEqual(
            { field: 'hiddenCategories', local: ['a'], remote: ['a', 'b'] }
        );
    });

    it('rejects a kids flag instead of conflicting on it', () => {
        expect(() =>
            mergeVaultPayloads(
                { kidsFlag: false } as VaultPayload,
                { kidsFlag: true } as VaultPayload
            )
        ).toThrow(/not allowed/);
    });

    it('same category sets in different order are not a conflict', () => {
        const { merged, conflicts } = mergeVaultPayloads(
            { hiddenCategories: ['a', 'b'] },
            { hiddenCategories: ['b', 'a'] }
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
