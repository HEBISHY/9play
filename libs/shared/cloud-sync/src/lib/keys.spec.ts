import { deriveVaultKeys, VaultKeys } from './keys';
import { normalizeServerAddress } from './normalize';

// Synthetic fixture only; example.test is a reserved domain.
const TRIPLE = {
    serverUrl: 'https://example.test:8080/panel/get.php?username=x&password=y',
    username: 'trial-user',
    password: 'correct-horse-battery-42',
};

// Fixed derivation vectors for TRIPLE (format v1). If these change, the
// derivation changed and every existing trial vault becomes unreachable.
const EXPECTED = {
    serverNormalized: 'example.test:8080/panel',
    vaultId: '4hMZPHKjqyoXY-UTEUZs4g',
    authToken: 'PQhxWIoOqcaLMC_rSDv-DmtHHiiNxWtbTi7BO7XBE_U',
    encKeyHex:
        '3753139e9836cd281dc40a4a9e905ea4e2db906b7caff081cad36063800eb18a',
};

const toHex = (bytes: Uint8Array): string =>
    [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

describe('deriveVaultKeys', () => {
    jest.setTimeout(120_000);
    let base: VaultKeys;

    beforeAll(async () => {
        base = await deriveVaultKeys(TRIPLE);
    });

    it('matches the fixed v1 vectors', () => {
        expect(base.serverNormalized).toBe(EXPECTED.serverNormalized);
        expect(base.vaultId).toBe(EXPECTED.vaultId);
        expect(base.authToken).toBe(EXPECTED.authToken);
        expect(toHex(base.encKey)).toBe(EXPECTED.encKeyHex);
        expect(base.encKey).toHaveLength(32);
    });

    it('same triple derives the same vault', async () => {
        const again = await deriveVaultKeys(TRIPLE);
        expect(again.vaultId).toBe(base.vaultId);
        expect(again.authToken).toBe(base.authToken);
        expect(toHex(again.encKey)).toBe(toHex(base.encKey));
    });

    it('equivalent server spellings normalise identically', () => {
        // Same normalised address => same salt => same vault; asserted at
        // the normalisation layer to avoid another Argon2id run.
        expect(normalizeServerAddress('http://EXAMPLE.test.:8080/panel/')).toBe(
            base.serverNormalized
        );
    });

    it('changing one password character changes everything', async () => {
        const changed = await deriveVaultKeys({
            ...TRIPLE,
            password: 'correct-horse-battery-43',
        });
        expect(changed.vaultId).not.toBe(base.vaultId);
        expect(changed.authToken).not.toBe(base.authToken);
        expect(toHex(changed.encKey)).not.toBe(toHex(base.encKey));
    });

    it('a trailing space in the password is a different identity', async () => {
        const spaced = await deriveVaultKeys({
            ...TRIPLE,
            password: `${TRIPLE.password} `,
        });
        expect(spaced.vaultId).not.toBe(base.vaultId);
    });

    it('a trailing space in the username is a different identity', async () => {
        const spaced = await deriveVaultKeys({
            ...TRIPLE,
            username: `${TRIPLE.username} `,
        });
        expect(spaced.vaultId).not.toBe(base.vaultId);
    });

    it.each([
        ['123456'],
        ['password1'],
        ['aaaaaa'],
        [' 123456 '],
        ['qwerty99'],
        ['1990'],
        ['short'],
    ])('rejects severely weak password %j', async (password) => {
        await expect(deriveVaultKeys({ ...TRIPLE, password })).rejects.toThrow(
            /too weak/
        );
    });

    it.each([[''], ['   ']])(
        'rejects blank username/password %j',
        async (value) => {
            await expect(
                deriveVaultKeys({ ...TRIPLE, username: value })
            ).rejects.toThrow(/required/);
            await expect(
                deriveVaultKeys({ ...TRIPLE, password: value })
            ).rejects.toThrow(/required/);
        }
    );
});

describe('normalizeServerAddress (PR #28 rules)', () => {
    it('drops scheme and scheme-default port only', () => {
        expect(normalizeServerAddress('http://example.test:80')).toBe(
            'example.test'
        );
        expect(normalizeServerAddress('https://example.test:443')).toBe(
            'example.test'
        );
        expect(normalizeServerAddress('http://example.test:443')).toBe(
            'example.test:443'
        );
        expect(normalizeServerAddress('https://example.test:80')).toBe(
            'example.test:80'
        );
    });

    it('strips known Xtream endpoints and their query', () => {
        expect(
            normalizeServerAddress(
                'https://example.test/player_api.php?username=a&password=b'
            )
        ).toBe('example.test');
    });

    it('rejects bare hosts, embedded credentials and fragments', () => {
        expect(() => normalizeServerAddress('example.test')).toThrow();
        expect(() =>
            normalizeServerAddress('https://user:pass@example.test')
        ).toThrow();
        expect(() => normalizeServerAddress('https://example.test/#x')).toThrow();
    });

    it('rejects non-canonical IPv4 forms', () => {
        expect(() => normalizeServerAddress('http://010.0.0.1')).toThrow();
        expect(() => normalizeServerAddress('http://2130706433')).toThrow();
    });
});
