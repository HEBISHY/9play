import { cleanEpisodeTitle } from './episode-title.util';

describe('cleanEpisodeTitle', () => {
    it('drops the series name, the episode code and a literal undefined', () => {
        expect(
            cleanEpisodeTitle('Harbor Lights S01E01 undefined', 'Harbor Lights')
        ).toBe('');
        expect(
            cleanEpisodeTitle(
                'Harbor Lights - S01E02 - undefined',
                'Harbor Lights'
            )
        ).toBe('');
        expect(cleanEpisodeTitle('Harbor Lights S01E03', 'Harbor Lights')).toBe(
            ''
        );
    });

    it('keeps the editorial name behind the decorations', () => {
        expect(
            cleanEpisodeTitle(
                'Harbor Lights S01E01 - The Beginning',
                'Harbor Lights'
            )
        ).toBe('The Beginning');
        expect(cleanEpisodeTitle('S01E01 - The Beginning')).toBe(
            'The Beginning'
        );
        expect(cleanEpisodeTitle('The Beginning - S01E01')).toBe(
            'The Beginning'
        );
        expect(cleanEpisodeTitle('1x02 The Storm')).toBe('The Storm');
    });

    it('strips placeholders and codes without a known series name', () => {
        expect(cleanEpisodeTitle('Harbor Lights S01E01 undefined')).toBe(
            'Harbor Lights'
        );
        expect(cleanEpisodeTitle('undefined')).toBe('');
        expect(cleanEpisodeTitle('S01E01')).toBe('');
        expect(cleanEpisodeTitle(null)).toBe('');
        expect(cleanEpisodeTitle('  ')).toBe('');
    });

    it('leaves real names that merely contain those words alone', () => {
        expect(cleanEpisodeTitle('Undefined Behavior')).toBe(
            'Undefined Behavior'
        );
        expect(cleanEpisodeTitle('The S01E01 Tapes')).toBe('The S01E01 Tapes');
        expect(cleanEpisodeTitle('Episode 3')).toBe('Episode 3');
        // A series name that is only the start of a longer real name.
        expect(cleanEpisodeTitle('Harbor Lights Out', 'Harbor')).toBe(
            'Harbor Lights Out'
        );
    });
});
