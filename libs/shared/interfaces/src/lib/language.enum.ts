/**
 * Enum with all languages that are available in the application
 */
export enum Language {
    ARABIC = 'ar',
    MOROCCAN_ARABIC = 'ary',
    ENGLISH = 'en',
    KOREAN = 'ko',
    RUSSIAN = 'ru',
    GERMAN = 'de',
    SPANISH = 'es',
    CHINESE = 'zh',
    TRADITIONAL_CHINESE = 'zhtw',
    FRENCH = 'fr',
    ITALIAN = 'it',
    TURKISH = 'tr',
    JAPANESE = 'ja',
    DUTCH = 'nl',
    BELARUSIAN = 'by',
    POLISH = 'pl',
    PORTUGUESE_PORTUGAL = 'pt-PT',
    PORTUGUESE_BRAZIL = 'pt-BR',
    GREEK = 'el',
    HUNGARIAN = 'hu',
    UKRAINIAN = 'uk',
}

const SUPPORTED_LANGUAGES = new Set<string>(Object.values(Language));

/** Canonicalize saved language codes; legacy Portuguese was Brazilian. */
export function normalizeAppLanguage(value: unknown): Language {
    const code =
        typeof value === 'string'
            ? value.trim().replace(/_/g, '-').toLowerCase()
            : '';
    if (code === 'pt' || code === 'pt-br') {
        return Language.PORTUGUESE_BRAZIL;
    }
    if (code === 'pt-pt') {
        return Language.PORTUGUESE_PORTUGAL;
    }
    return SUPPORTED_LANGUAGES.has(code) ? (code as Language) : Language.ARABIC;
}

/**
 * Set only when the user picks a language in Settings and saves. Builds
 * before Arabic became the default auto-saved English into the settings and
 * the cold-start hint without the user ever choosing it, so a stored English
 * value without this marker is that old default, not a choice.
 */
export const EXPLICIT_LANGUAGE_STORAGE_KEY =
    'iptvnator:language-explicitly-chosen';

interface ExplicitLanguageStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

function explicitLanguageStorage(): ExplicitLanguageStorage | null {
    // This module is also compiled into the Node web-backend, where the
    // DOM lib (and localStorage) does not exist.
    const storage = (
        globalThis as { localStorage?: ExplicitLanguageStorage }
    ).localStorage;
    return storage ?? null;
}

export function hasExplicitLanguageChoice(): boolean {
    try {
        return (
            explicitLanguageStorage()?.getItem(
                EXPLICIT_LANGUAGE_STORAGE_KEY
            ) === '1'
        );
    } catch {
        return false;
    }
}

export function markExplicitLanguageChoice(): void {
    try {
        explicitLanguageStorage()?.setItem(
            EXPLICIT_LANGUAGE_STORAGE_KEY,
            '1'
        );
    } catch {
        // Storage may be unavailable; the saved language still applies for
        // this session and any non-English choice survives on its own.
    }
}

/**
 * Language to run with for a stored value: missing/unsupported values and a
 * never-chosen auto-saved English default resolve to Arabic, while any
 * language the user actually saved (English included, once marked) is kept.
 */
export function resolveStoredAppLanguage(value: unknown): Language {
    const language = normalizeAppLanguage(value);
    return language === Language.ENGLISH && !hasExplicitLanguageChoice()
        ? Language.ARABIC
        : language;
}
