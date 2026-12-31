/**
 * Yallakora match-center HTML parser (primary matches source, no key).
 * The page groups matches in `.matchCard` league blocks; each match is
 * an `.item` with `.teamsData` (teamA/teamB names + logos, MResult
 * score/time) and `.matchInfo` list items carrying the broadcaster
 * channel and, when announced, the commentator. Parsing is tolerant
 * string work (no DOM) so it runs identically in Electron, web and
 * tests, and a markup drift degrades to fewer matches, never a crash.
 * Only the approved leagues are kept: Egyptian, Saudi, the big five
 * and the Champions League.
 */
import type { FootballMatch, MatchLeagueId, MatchState } from './matches';

export function yallakoraMatchCenterUrl(dateKey: string): string {
    return `https://www.yallakora.com/matches-center?date=${dateKey}`;
}

const LEAGUE_PATTERNS: readonly (readonly [RegExp, MatchLeagueId])[] = [
    [/الدوري المصري/, 'egy'],
    [/دوري روشن|الدوري السعودي/, 'ksa'],
    [/الدوري الإنجليزي|الدوري الانجليزي/, 'eng'],
    [/الدوري الإسباني|الدوري الاسباني/, 'esp'],
    [/الدوري الإيطالي|الدوري الايطالي/, 'ita'],
    [/الدوري الألماني|الدوري الالماني/, 'ger'],
    [/الدوري الفرنسي/, 'fra'],
    [/دوري أبطال أوروبا|دوري ابطال اوروبا/, 'ucl'],
];

function leagueOfTitle(title: string): MatchLeagueId | null {
    for (const [pattern, id] of LEAGUE_PATTERNS) {
        if (pattern.test(title)) return id;
    }
    return null;
}

function decodeEntities(text: string): string {
    return text
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&#(\d+);/g, (_, n: string) =>
            String.fromCodePoint(Number(n))
        );
}

function textOf(html: string): string {
    return decodeEntities(html.replace(/<[^>]*>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim();
}

function attrOf(tag: string, name: string): string {
    const match = new RegExp(`${name}=["']([^"']*)["']`).exec(tag);
    return match ? decodeEntities(match[1]) : '';
}

/** First block whose class list contains `cls`, with its inner HTML. */
function blockByClass(html: string, cls: string): string {
    const open = new RegExp(
        `<(\\w+)[^>]*class=["'][^"']*\\b${cls}\\b[^"']*["'][^>]*>`
    ).exec(html);
    if (!open) return '';
    const tag = open[1];
    let depth = 1;
    const scanner = new RegExp(`<${tag}\\b[^>]*>|</${tag}>`, 'g');
    scanner.lastIndex = open.index + open[0].length;
    let step: RegExpExecArray | null;
    while ((step = scanner.exec(html)) !== null) {
        depth += step[0].startsWith('</') ? -1 : 1;
        if (depth === 0) return html.slice(open.index + open[0].length, step.index);
    }
    return html.slice(open.index + open[0].length);
}

function teamOf(itemHtml: string, cls: string): { name: string; logo: string } {
    const block = blockByClass(itemHtml, cls);
    if (!block) return { name: '', logo: '' };
    const nameMatch = /<p[^>]*>([\s\S]*?)<\/p>/.exec(block);
    const img = /<img[^>]*>/.exec(block)?.[0] ?? '';
    const logo = attrOf(img, 'data-src') || attrOf(img, 'src');
    return {
        name: nameMatch ? textOf(nameMatch[1]) : textOf(block),
        logo: logo.startsWith('//') ? `https:${logo}` : logo,
    };
}

/** Africa/Cairo offset (ms) for a date, via Intl — Yallakora times are Cairo. */
function cairoOffsetMs(atMs: number): number {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Africa/Cairo',
        hour12: false,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    }).formatToParts(new Date(atMs));
    const get = (type: string) =>
        Number(parts.find((p) => p.type === type)?.value ?? 0);
    const asUtc = Date.UTC(
        get('year'),
        get('month') - 1,
        get('day'),
        get('hour') % 24,
        get('minute'),
        get('second')
    );
    return asUtc - Math.floor(atMs / 1000) * 1000;
}

/** "8:00 م" / "20:00" / "08:00 PM" on the window day (Cairo) → epoch ms. */
function kickoffOf(
    timeText: string,
    window: { fromMs: number; dateKey: string }
): number | null {
    const match = /(\d{1,2})[:٫](\d{2})\s*(ص|م|AM|PM)?/i.exec(timeText);
    if (!match) return null;
    let hour = Number(match[1]);
    const minute = Number(match[2]);
    const meridiem = (match[3] ?? '').toUpperCase();
    if ((meridiem === 'م' || meridiem === 'PM') && hour < 12) hour += 12;
    if ((meridiem === 'ص' || meridiem === 'AM') && hour === 12) hour = 0;
    const [year, month, day] = window.dateKey.split('-').map(Number);
    const utcGuess = Date.UTC(year, month - 1, day, hour, minute);
    return utcGuess - cairoOffsetMs(utcGuess);
}

interface MatchInfo {
    broadcaster: string;
    commentator: string;
}

const CHANNEL_HINT =
    /قناة|channel|on sport|اون سبورت|bein|بي إن|بي ان|ssc|ثمانية|الكأس|alkass|أبوظبي|دبي الرياضية|الشارقة/i;

function infoOf(itemHtml: string): MatchInfo {
    const info: MatchInfo = { broadcaster: '', commentator: '' };
    // Real markup (verified 2026-12-28): broadcaster is a top
    // `<div class="channel icon-channel">ON Sport</div>`, not matchInfo.
    const channel = /<div[^>]*class=["'][^"']*\bicon-channel\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/.exec(itemHtml);
    if (channel) info.broadcaster = textOf(channel[1]);
    const mic = /<div[^>]*class=["'][^"']*\b(?:icon-mic|commentator)\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/.exec(itemHtml);
    if (mic) info.commentator = textOf(mic[1]).replace(/^.*?المعلق\s*[:：]?\s*/, '').trim();
    const block = blockByClass(itemHtml, 'matchInfo');
    if (!block) return info;
    for (const li of block.match(/<li[^>]*>[\s\S]*?<\/li>/g) ?? []) {
        const text = textOf(li);
        if (!text) continue;
        if (/المعلق|commentator|icon-mic|icon-comment/i.test(li + text)) {
            info.commentator = text
                .replace(/^.*?المعلق\s*[:：]?\s*/, '')
                .trim();
        } else if (
            !info.broadcaster &&
            (/icon-channel|icon-tv/i.test(li) || CHANNEL_HINT.test(text))
        ) {
            info.broadcaster = text.replace(/^القناة( الناقلة)?\s*[:：]?\s*/, '').trim();
        }
    }
    return info;
}

function stateOf(
    itemClass: string,
    timeText: string,
    hasScore: boolean
): { state: MatchState; minute: string } {
    const minuteMatch = /(\d{1,3}(?:\+\d{1,2})?)\s*'/.exec(timeText);
    // STRICT: finished wins over any live word/minute still printed.
    if (/\bfinish\b/.test(itemClass) || /انتهت|انتهى|نهاية/.test(timeText)) {
        return { state: 'finished', minute: '' };
    }
    if (
        /\blive\b/.test(itemClass) ||
        /مباشر|الشوط|استراحة|بين الشوطين/.test(timeText) ||
        minuteMatch
    ) {
        return {
            state: 'live',
            minute: minuteMatch ? `${minuteMatch[1]}'` : timeText,
        };
    }
    if (hasScore && !/\d{1,2}:\d{2}/.test(timeText)) {
        return { state: 'finished', minute: '' };
    }
    return { state: 'upcoming', minute: '' };
}

/**
 * Parse one match-center page for the given local day window. Items
 * outside the approved leagues are dropped; a page with no recognizable
 * cards returns [] so the caller falls back to ESPN.
 */
export function parseYallakoraMatches(
    html: string,
    window: { fromMs: number; toMs: number; dateKey: string },
    nowMs: number
): FootballMatch[] {
    if (!html || !html.includes('matchCard')) return [];
    const matches: FootballMatch[] = [];
    // League titles in document order; each item belongs to the last
    // title before it.
    const titles: { index: number; leagueId: MatchLeagueId | null }[] = [];
    // Real markup: league name is an <h2> nested inside .title > a.tourTitle;
    // a non-greedy .title capture stops at the nested logo div and reads ''.
    const titleRe = /<h2[^>]*>([\s\S]*?)<\/h2>/g;
    let titleMatch: RegExpExecArray | null;
    while ((titleMatch = titleRe.exec(html)) !== null) {
        titles.push({
            index: titleMatch.index,
            leagueId: leagueOfTitle(textOf(titleMatch[1])),
        });
    }
    const itemRe = /<div[^>]*class=["']([^"']*\bitem\b[^"']*)["'][^>]*>/g;
    let itemMatch: RegExpExecArray | null;
    const starts: { index: number; cls: string }[] = [];
    while ((itemMatch = itemRe.exec(html)) !== null) {
        starts.push({ index: itemMatch.index, cls: itemMatch[1] });
    }
    for (let i = 0; i < starts.length; i++) {
        const { index, cls } = starts[i];
        const end = starts[i + 1]?.index ?? html.length;
        const itemHtml = html.slice(index, Math.min(end, index + 20000));
        const leagueId = [...titles]
            .reverse()
            .find((t) => t.index < index)?.leagueId;
        if (!leagueId) continue;
        const home = teamOf(itemHtml, 'teamA');
        const away = teamOf(itemHtml, 'teamB');
        if (!home.name || !away.name) continue;
        const resultBlock = blockByClass(itemHtml, 'MResult');
        const scores: number[] = [];
        const scoreRe =
            /class=["'][^"']*\b(?:result|score)\b[^"']*["'][^>]*>([\s\S]*?)</g;
        let scoreMatch: RegExpExecArray | null;
        while ((scoreMatch = scoreRe.exec(resultBlock)) !== null) {
            scores.push(Number(textOf(scoreMatch[1])));
        }
        const timeText = textOf(blockByClass(resultBlock, 'time'));
        const hasScore = scores.length >= 2 && scores.every(Number.isFinite);
        const { state, minute } = stateOf(cls, timeText, hasScore);
        const parsedKickoff = kickoffOf(timeText, window);
        const minuteNumber = Number.parseInt(minute, 10);
        const kickoffMs =
            parsedKickoff ??
            (state === 'live' && Number.isFinite(minuteNumber)
                ? nowMs - minuteNumber * 60_000
                : state === 'finished'
                  ? Math.min(nowMs - 2 * 3600_000, window.toMs - 1)
                  : window.fromMs);
        if (state === 'upcoming' && parsedKickoff === null) continue;
        const href = attrOf(/<a[^>]*>/.exec(itemHtml)?.[0] ?? '', 'href');
        const info = infoOf(itemHtml);
        matches.push({
            id: `yk-${leagueId}-${href || `${home.name}-${away.name}-${window.dateKey}`}`,
            leagueId,
            kickoffMs,
            state,
            minute,
            homeName: home.name,
            awayName: away.name,
            homeLogo: home.logo,
            awayLogo: away.logo,
            homeScore: state === 'upcoming' || !hasScore ? null : scores[0],
            awayScore: state === 'upcoming' || !hasScore ? null : scores[1],
            broadcaster: info.broadcaster,
            commentator: info.commentator,
            statusText: state === 'live' ? timeText : '',
        });
    }
    return matches.sort((a, b) => a.kickoffMs - b.kickoffMs);
}
