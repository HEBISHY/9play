import type { FootballMatch } from '../matches/matches';
import {
    nextMatchTimeLabel,
    notificationsEnabled,
    parseLastChannel,
    pickNextMatch,
} from './tray-state.service';

const NOW = Date.UTC(2026, 11, 31, 12, 0, 0);

function match(partial: Partial<FootballMatch>): FootballMatch {
    return {
        id: 'm',
        leagueId: 'eng',
        kickoffMs: NOW + 3600_000,
        state: 'upcoming',
        minute: '',
        homeName: 'Arsenal',
        awayName: 'Fulham',
        homeLogo: '',
        awayLogo: '',
        homeScore: null,
        awayScore: null,
        broadcaster: '',
        commentator: '',
        ...partial,
    } as FootballMatch;
}

describe('tray state (STRICT)', () => {
    it('STRICT: next match is live first, finished never', () => {
        const live = match({ id: 'live', state: 'live', minute: "67'" });
        const soon = match({ id: 'soon', kickoffMs: NOW + 600_000 });
        const done = match({
            id: 'done',
            state: 'finished',
            kickoffMs: NOW - 7200_000,
        });
        expect(pickNextMatch([soon, done, live], NOW)?.id).toBe('live');
        expect(pickNextMatch([done], NOW)).toBeNull();
        expect(nextMatchTimeLabel(live, NOW)).toContain('مباشر الآن');
        expect(nextMatchTimeLabel(soon, NOW)).toContain('تبدأ بعد 10 دقيقة');
    });

    it('STRICT: notifications default on, explicit off silences', () => {
        expect(notificationsEnabled({ getItem: () => null })).toBe(true);
        expect(notificationsEnabled({ getItem: () => 'off' })).toBe(false);
        expect(notificationsEnabled({ getItem: () => 'on' })).toBe(true);
    });

    it('STRICT: last channel parses only a valid watch target', () => {
        expect(parseLastChannel(null)).toBeNull();
        expect(parseLastChannel('not json')).toBeNull();
        expect(
            parseLastChannel(JSON.stringify({ name: 'ON Sport' }))
        ).toBeNull();
        const ok = parseLastChannel(
            JSON.stringify({
                name: 'ON Sport',
                watch: { link: ['/workspace/live'], state: { id: 1 } },
            })
        );
        expect(ok?.name).toBe('ON Sport');
        expect(ok?.watch.link).toEqual(['/workspace/live']);
    });
});
