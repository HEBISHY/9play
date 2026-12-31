import {
    arabicTeamName,
    type FootballMatch,
    type MatchChannel,
} from '../matches/matches';
import type { Reminder, ReminderWatchTarget } from './reminders';

/** Build the stored reminder for a match; watch target is the HD channel. */
export function buildMatchReminder(
    match: FootballMatch,
    channel: MatchChannel | null,
    watch: ReminderWatchTarget | undefined,
    arabic: boolean
): Reminder {
    const name = (n: string) => (arabic ? arabicTeamName(n) : n);
    return {
        id: match.id,
        kind: 'match',
        title: `${name(match.homeName)} × ${name(match.awayName)}`,
        subtitle: channel?.name ?? match.broadcaster ?? '',
        startMs: match.kickoffMs,
        watch,
        logos: [match.homeLogo, match.awayLogo].filter(Boolean),
        leagueLogo: match.leagueLogo || undefined,
    };
}
