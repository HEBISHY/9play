import { inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { FootballMatch } from '../matches/matches';
import {
    bundledChannelLogo,
    rankMatches,
} from '../matches/matches-ranking';
import { MatchesDataService } from '../matches/matches-data.service';

export const NOTIFICATIONS_ENABLED_STORAGE = '9play.notifications.enabled';
export const LAST_CHANNEL_STORAGE = '9play.lastChannel.v1';
const REFRESH_MS = 5 * 60_000;

export interface LastChannel {
    readonly name: string;
    readonly logo?: string;
    readonly watch: { link: string[]; state?: unknown };
}

/** Bundled broadcaster logo as an absolute URL the tray window can load. */
export function broadcasterLogoUrl(broadcaster: string): string {
    const bundled = bundledChannelLogo(broadcaster, true);
    if (!bundled) return '';
    try {
        return new URL(bundled, window.location.href).href;
    } catch {
        return '';
    }
}

/** Tray action -> in-app route (proven navigateByUrl paths). */
export function trayActionRoute(
    action: string,
    last: LastChannel | null
): string | null {
    switch (action) {
        case 'matches':
            return '/workspace/matches';
        case 'favorites':
            return '/workspace/global-favorites';
        case 'settings':
            return '/workspace/settings/general';
        case 'live':
            return last?.watch.link.join('/') ?? '/workspace/dashboard';
        default:
            return null;
    }
}

/** Notifications default on; only an explicit off silences reminders. */
export function notificationsEnabled(
    storage: Pick<Storage, 'getItem'> = localStorage
): boolean {
    return storage.getItem(NOTIFICATIONS_ENABLED_STORAGE) !== 'off';
}

export function parseLastChannel(raw: string | null): LastChannel | null {
    if (!raw) return null;
    try {
        const p = JSON.parse(raw) as Partial<LastChannel>;
        const link = p.watch?.link;
        if (
            typeof p.name !== 'string' ||
            !p.name.trim() ||
            !Array.isArray(link) ||
            !link.every((s) => typeof s === 'string')
        ) {
            return null;
        }
        return {
            name: p.name,
            logo: typeof p.logo === 'string' ? p.logo : '',
            watch: { link: [...link], state: p.watch?.state },
        };
    } catch {
        return null;
    }
}

/** Live first, then the most important upcoming match (365Scores order). */
export function pickNextMatch(
    matches: readonly FootballMatch[],
    nowMs: number
): FootballMatch | null {
    const relevant = matches.filter(
        (m) => m.state === 'live' || m.kickoffMs >= nowMs - 15 * 60_000
    );
    return rankMatches(relevant, nowMs)[0] ?? null;
}

export function nextMatchTimeLabel(
    match: FootballMatch,
    nowMs: number
): string {
    if (match.state === 'live') {
        return match.minute
            ? `مباشر الآن · ${match.minute}`
            : 'مباشر الآن';
    }
    const time = new Date(match.kickoffMs).toLocaleTimeString('ar-EG', {
        hour: 'numeric',
        minute: '2-digit',
    });
    const minutes = Math.round((match.kickoffMs - nowMs) / 60_000);
    if (minutes <= 0) return time;
    if (minutes < 60) return `${time} · تبدأ بعد ${minutes} دقيقة`;
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest
        ? `${time} · تبدأ بعد ${hours} ساعة و${rest} دقيقة`
        : `${time} · تبدأ بعد ${hours} ساعة`;
}

/**
 * Feeds the navy tray menu beside the clock (agreed 2026-12-31) with
 * the facts the renderer owns — next match, last played channel,
 * notifications flag — and runs the menu actions picked there.
 */
@Injectable({ providedIn: 'root' })
export class TrayStateService {
    private readonly matchesData = inject(MatchesDataService, {
        optional: true,
    });
    private readonly router = inject(Router, { optional: true });
    readonly notificationsOn = signal(notificationsEnabled());
    private timer?: ReturnType<typeof setInterval>;
    private nextMatch: FootballMatch | null = null;

    start(): void {
        if (this.timer || !window.electron?.updateTrayState) return;
        window.electron.onTrayAction?.((action) => this.onAction(action));
        void this.refresh();
        this.timer = setInterval(() => void this.refresh(), REFRESH_MS);
    }

    private async refresh(): Promise<void> {
        try {
            const today = await this.matchesData?.loadDay(0);
            const tomorrow = today?.matches.some(
                (m) => m.state !== 'finished'
            )
                ? null
                : await this.matchesData?.loadDay(1);
            this.nextMatch = pickNextMatch(
                [...(today?.matches ?? []), ...(tomorrow?.matches ?? [])],
                Date.now()
            );
        } catch {
            this.nextMatch = null;
        }
        this.push();
    }

    private push(): void {
        void window.electron
            ?.updateTrayState({
                nextMatch: this.nextMatch
                    ? {
                          title: `${this.nextMatch.homeName} × ${this.nextMatch.awayName}`,
                          timeLabel: nextMatchTimeLabel(
                              this.nextMatch,
                              Date.now()
                          ),
                          homeName: this.nextMatch.homeName,
                          awayName: this.nextMatch.awayName,
                          homeLogo: this.nextMatch.homeLogo,
                          awayLogo: this.nextMatch.awayLogo,
                          leagueName: this.nextMatch.leagueName ?? '',
                          leagueLogo: this.nextMatch.leagueLogo ?? '',
                          broadcasterName: this.nextMatch.broadcaster ?? '',
                          broadcasterLogo: broadcasterLogoUrl(
                              this.nextMatch.broadcaster ?? ''
                          ),
                      }
                    : null,
                lastChannel: parseLastChannel(
                    localStorage.getItem(LAST_CHANNEL_STORAGE)
                ),
                notificationsEnabled: this.notificationsOn(),
            })
            .catch(() => undefined);
    }

    private onAction(action: string): void {
        const last = parseLastChannel(
            localStorage.getItem(LAST_CHANNEL_STORAGE)
        );
        const route = trayActionRoute(action, last);
        if (route && action !== 'live') {
            void this.router?.navigateByUrl(route);
            return;
        }
        switch (action) {
            case 'live':
                if (last) {
                    void this.router?.navigate([...last.watch.link], {
                        state: last.watch.state as Record<string, unknown>,
                    });
                } else if (route) {
                    void this.router?.navigateByUrl(route);
                }
                break;
            case 'last-channel': {
                if (last) {
                    void this.router?.navigate([...last.watch.link], {
                        state: last.watch.state as Record<string, unknown>,
                    });
                }
                break;
            }
            case 'toggle-notifications': {
                const next = !this.notificationsOn();
                this.notificationsOn.set(next);
                localStorage.setItem(
                    NOTIFICATIONS_ENABLED_STORAGE,
                    next ? 'on' : 'off'
                );
                this.push();
                break;
            }
        }
    }
}
