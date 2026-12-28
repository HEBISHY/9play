import {
    fetchMatchSourceText,
    validateMatchSourceUrl,
} from './matches-source.events';

describe('matches source IPC fetch', () => {
    it('allowlist: only the matches hosts over https', () => {
        expect(
            validateMatchSourceUrl(
                'https://www.yallakora.com/match-center/?date=2026-12-28'
            ).hostname
        ).toBe('www.yallakora.com');
        expect(
            validateMatchSourceUrl(
                'https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard'
            ).hostname
        ).toBe('site.api.espn.com');
        expect(() =>
            validateMatchSourceUrl('https://evil.example.com/x')
        ).toThrow();
        expect(() =>
            validateMatchSourceUrl('http://www.yallakora.com/')
        ).toThrow();
        expect(() =>
            validateMatchSourceUrl('https://user:pass@www.yallakora.com/')
        ).toThrow();
        expect(() => validateMatchSourceUrl(42)).toThrow();
    });

    it('fetches text and re-validates redirects', async () => {
        const ok = jest.fn(async () => new Response('<html>ok</html>'));
        await expect(
            fetchMatchSourceText('https://www.yallakora.com/match-center/', ok)
        ).resolves.toBe('<html>ok</html>');

        const redirectOut = jest.fn(
            async () =>
                new Response(null, {
                    status: 302,
                    headers: { location: 'https://evil.example.com/' },
                })
        );
        await expect(
            fetchMatchSourceText(
                'https://www.yallakora.com/match-center/',
                redirectOut
            )
        ).rejects.toThrow();
    });

    it('rejects HTTP errors and oversized bodies', async () => {
        const notFound = jest.fn(
            async () => new Response('nope', { status: 404 })
        );
        await expect(
            fetchMatchSourceText('https://www.kooora.com/', notFound)
        ).rejects.toThrow('404');

        const huge = jest.fn(
            async () =>
                new Response('x', {
                    headers: { 'content-length': '99999999' },
                })
        );
        await expect(
            fetchMatchSourceText('https://www.yallakora.com/', huge)
        ).rejects.toThrow('too large');
    });
});
