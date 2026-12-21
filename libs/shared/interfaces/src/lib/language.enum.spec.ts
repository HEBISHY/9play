import {
    EXPLICIT_LANGUAGE_STORAGE_KEY,
    Language,
    normalizeAppLanguage,
    resolveStoredAppLanguage,
} from './language.enum';

describe('normalizeAppLanguage', () => {
    it.each([
        ['pt', Language.PORTUGUESE_BRAZIL],
        [' PT_br ', Language.PORTUGUESE_BRAZIL],
        ['pt-PT', Language.PORTUGUESE_PORTUGAL],
        ['pt_pt', Language.PORTUGUESE_PORTUGAL],
        ['de', Language.GERMAN],
        ['unsupported', Language.ARABIC],
        [undefined, Language.ARABIC],
        ['en', Language.ENGLISH],
    ])('normalizes saved language %p', (input, expected) => {
        expect(normalizeAppLanguage(input)).toBe(expected);
        expect(normalizeAppLanguage(expected)).toBe(expected);
    });
});

describe('resolveStoredAppLanguage', () => {
    const storage = new Map<string, string>();

    beforeAll(() => {
        // This project's Jest environment is Node: no DOM localStorage.
        Object.assign(globalThis, {
            localStorage: {
                getItem: (key: string) => storage.get(key) ?? null,
                setItem: (key: string, value: string) =>
                    storage.set(key, value),
                removeItem: (key: string) => storage.delete(key),
            },
        });
    });

    afterEach(() => localStorage.removeItem(EXPLICIT_LANGUAGE_STORAGE_KEY));

    it('opens in Arabic on first run and for the old auto-saved English default', () => {
        expect(resolveStoredAppLanguage(undefined)).toBe(Language.ARABIC);
        expect(resolveStoredAppLanguage(Language.ENGLISH)).toBe(
            Language.ARABIC
        );
    });

    it('keeps English once the user explicitly chose it', () => {
        localStorage.setItem(EXPLICIT_LANGUAGE_STORAGE_KEY, '1');
        expect(resolveStoredAppLanguage(Language.ENGLISH)).toBe(
            Language.ENGLISH
        );
    });

    it('keeps any other saved language', () => {
        expect(resolveStoredAppLanguage(Language.GERMAN)).toBe(Language.GERMAN);
        expect(resolveStoredAppLanguage('pt')).toBe(Language.PORTUGUESE_BRAZIL);
    });
});
