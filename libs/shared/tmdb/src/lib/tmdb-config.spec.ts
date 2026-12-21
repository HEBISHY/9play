import { Language } from '@iptvnator/shared/interfaces';
import {
    tmdbSearchLanguageForTitle,
    tmdbSearchLanguagesForTitle,
    toTmdbLanguage,
} from './tmdb-config';

describe('toTmdbLanguage', () => {
    it('maps app languages to TMDB codes', () => {
        expect(toTmdbLanguage(Language.GERMAN)).toBe('de-DE');
        expect(toTmdbLanguage(Language.RUSSIAN)).toBe('ru-RU');
        expect(toTmdbLanguage(Language.UKRAINIAN)).toBe('uk-UA');
    });

    it.each([
        ['pt', 'pt-BR'],
        ['pt-BR', 'pt-BR'],
        ['PT_br', 'pt-BR'],
        ['pt-PT', 'pt-PT'],
    ])('maps Portuguese %s to %s', (input, expected) => {
        expect(toTmdbLanguage(input)).toBe(expected);
    });

    it('falls back to Arabic for unknown values', () => {
        expect(toTmdbLanguage(undefined)).toBe('ar-SA');
        expect(toTmdbLanguage('xx')).toBe('ar-SA');
    });
});

describe('tmdbSearchLanguageForTitle', () => {
    it('keeps Ukrainian for Cyrillic and Latin titles', () => {
        expect(
            tmdbSearchLanguageForTitle(
                'Тіні забутих предків',
                Language.UKRAINIAN
            )
        ).toBe('uk-UA');
        expect(
            tmdbSearchLanguageForTitle('The Matrix', Language.UKRAINIAN)
        ).toBe('uk-UA');
    });

    it('uses the app language for Latin titles', () => {
        expect(tmdbSearchLanguageForTitle('The Matrix', Language.GERMAN)).toBe(
            'de-DE'
        );
    });

    it('switches to ru-RU for Cyrillic titles when the app language is not Cyrillic-based', () => {
        expect(
            tmdbSearchLanguageForTitle('Ирония судьбы', Language.ENGLISH)
        ).toBe('ru-RU');
        expect(
            tmdbSearchLanguageForTitle('Ирония судьбы', Language.GERMAN)
        ).toBe('ru-RU');
    });

    it('switches to ar-SA for Arabic titles when the app language is not Arabic', () => {
        // Illustrative synthetic Arabic title: searched in en-US it comes
        // back under its English translation and fails the exact-match gate.
        expect(
            tmdbSearchLanguageForTitle('أمثلة تجريبية', Language.ENGLISH)
        ).toBe('ar-SA');
        expect(
            tmdbSearchLanguagesForTitle('أمثلة تجريبية', Language.ENGLISH)
        ).toEqual(['ar-SA']);
    });

    it('keeps Arabic app languages for Arabic titles', () => {
        expect(
            tmdbSearchLanguageForTitle('أمثلة تجريبية', Language.ARABIC)
        ).toBe('ar-SA');
        expect(
            tmdbSearchLanguageForTitle(
                'أمثلة تجريبية',
                Language.MOROCCAN_ARABIC
            )
        ).toBe('ar-MA');
    });

    it('keeps Cyrillic-based app languages for Cyrillic titles', () => {
        expect(
            tmdbSearchLanguageForTitle('Ирония судьбы', Language.RUSSIAN)
        ).toBe('ru-RU');
        expect(
            tmdbSearchLanguageForTitle('Ірония лёсу', Language.BELARUSIAN)
        ).toBe('be-BY');
    });
});
