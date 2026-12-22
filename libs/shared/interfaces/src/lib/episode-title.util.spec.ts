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

    it('drops everything before the episode code when a name follows it', () => {
        expect(
            cleanEpisodeTitle('Some Provider Prefix - S02E03 - The Storm')
        ).toBe('The Storm');
        expect(cleanEpisodeTitle('Harbor Lights S01E01 The Beginning')).toBe(
            'The Beginning'
        );
        expect(cleanEpisodeTitle('[S01E01] The Beginning')).toBe(
            'The Beginning'
        );
    });

    it('removes a placeholder segment in any separated position', () => {
        expect(cleanEpisodeTitle('undefined - The Beginning')).toBe(
            'The Beginning'
        );
        expect(cleanEpisodeTitle('The Beginning - null')).toBe('The Beginning');
        expect(cleanEpisodeTitle('S01E01 - undefined - The Beginning')).toBe(
            'The Beginning'
        );
        expect(cleanEpisodeTitle('undefined - S01E01 - The Beginning')).toBe(
            'The Beginning'
        );
        expect(cleanEpisodeTitle('The Beginning - undefined - S01E01')).toBe(
            'The Beginning'
        );
        expect(cleanEpisodeTitle('Harbor Lights - undefined - S01E01')).toBe(
            'Harbor Lights'
        );
        expect(
            cleanEpisodeTitle(
                'Harbor Lights - undefined - S01E01',
                'Harbor Lights'
            )
        ).toBe('');
        expect(cleanEpisodeTitle('The Beginning (undefined)')).toBe(
            'The Beginning'
        );
        expect(cleanEpisodeTitle('(null) The Beginning')).toBe('The Beginning');
        expect(cleanEpisodeTitle('S01E01 undefined The Beginning')).toBe(
            'The Beginning'
        );
        expect(cleanEpisodeTitle('null')).toBe('');
        expect(cleanEpisodeTitle('S01E01 - null')).toBe('');
    });

    it('removes the series name repeated after the episode code', () => {
        // The reported player title: series, code, series again.
        expect(
            cleanEpisodeTitle(
                'Blood and Sand - S04E05 - Blood and Sand',
                'Blood and Sand'
            )
        ).toBe('');
        // Also without being told the series name: what follows the code
        // repeats what stood before it.
        expect(
            cleanEpisodeTitle('Blood and Sand - S04E05 - Blood and Sand')
        ).toBe('');
        expect(
            cleanEpisodeTitle(
                'Blood and Sand - S04E05 - Blood and Sand - The Arena',
                'Blood and Sand'
            )
        ).toBe('The Arena');
        expect(
            cleanEpisodeTitle('S04E05 - Blood and Sand', 'Blood and Sand')
        ).toBe('');
        expect(
            cleanEpisodeTitle('The Arena - Blood and Sand', 'Blood and Sand')
        ).toBe('The Arena');
        expect(cleanEpisodeTitle('Blood and Sand', 'Blood and Sand')).toBe('');
    });
});
