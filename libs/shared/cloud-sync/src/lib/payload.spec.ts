import { fromBase64, toBase64 } from './bytes';
import {
    decryptVaultPayload,
    encryptVaultPayload,
    VaultPayload,
} from './payload';

// Synthetic key/vault only.
const ENC_KEY = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
const VAULT_ID = 'dHJpYWwtdmF1bHQtMDAwMQ';

const PAYLOAD: VaultPayload = {
    favorites: [{ id: 'fav-1', updatedAt: 100 }],
    playlists: [{ id: 'list-1', name: 'Trial', items: ['fav-1'] }],
    watchProgress: { 'item-1': { updatedAt: 200, positionSec: 42 } },
    watchHistory: [{ id: 'item-1', watchedAt: 150 }],
    lastSection: { value: 'movies', updatedAt: 300 },
    hiddenCategories: ['cat-a'],
    kidsFlag: true,
};

describe('vault payload encryption', () => {
    it('round-trips', () => {
        const blob = encryptVaultPayload(ENC_KEY, VAULT_ID, 3, PAYLOAD);
        expect(decryptVaultPayload(ENC_KEY, VAULT_ID, 3, blob)).toEqual(
            PAYLOAD
        );
    });

    it('uses a fresh nonce per write', () => {
        const a = encryptVaultPayload(ENC_KEY, VAULT_ID, 3, PAYLOAD);
        const b = encryptVaultPayload(ENC_KEY, VAULT_ID, 3, PAYLOAD);
        expect(a).not.toBe(b);
    });

    it('tampering fails', () => {
        const blob = encryptVaultPayload(ENC_KEY, VAULT_ID, 3, PAYLOAD);
        const bytes = fromBase64(blob);
        bytes[bytes.length - 1] ^= 1;
        expect(() =>
            decryptVaultPayload(ENC_KEY, VAULT_ID, 3, toBase64(bytes))
        ).toThrow();
    });

    it('a different version in the AAD fails', () => {
        const blob = encryptVaultPayload(ENC_KEY, VAULT_ID, 3, PAYLOAD);
        expect(() => decryptVaultPayload(ENC_KEY, VAULT_ID, 4, blob)).toThrow();
    });

    it('a different vault id in the AAD fails', () => {
        const blob = encryptVaultPayload(ENC_KEY, VAULT_ID, 3, PAYLOAD);
        expect(() =>
            decryptVaultPayload(ENC_KEY, 'b3RoZXItdmF1bHQtMDAwMg', 3, blob)
        ).toThrow();
    });

    it('rejects unknown top-level fields', () => {
        expect(() =>
            encryptVaultPayload(ENC_KEY, VAULT_ID, 1, {
                favorites: [],
                somethingElse: true,
            } as VaultPayload)
        ).toThrow(/not allowed/);
    });

    it.each([
        [{ kidsPin: '1234' }],
        [{ pinCode: '1234' }],
        [{ tmdbApiKey: 'secret' }],
        [{ favorites: [{ id: 'x', tmdb_id: 7 }] }],
        [{ playlists: [{ id: 'x', items: [], meta: { pin: '1' } }] }],
    ])('rejects PIN/TMDB under any name: %j', (extra) => {
        expect(() =>
            encryptVaultPayload(
                ENC_KEY,
                VAULT_ID,
                1,
                extra as unknown as VaultPayload
            )
        ).toThrow(/not allowed/);
    });
});
