import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    inject,
    OnInit,
    signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { selectAllPlaylistsMeta } from '@iptvnator/m3u-state';
import { buildXtreamNavigationTarget } from '@iptvnator/portal/shared/util';
import {
    buildMatchReminder,
    MATCH_LEAGUES,
    RemindersService,
    matchBroadcasterChannel,
    MatchesDataService,
    rankMatches,
    suggestChannel,
    type FootballMatch,
    type MatchChannel,
} from '@iptvnator/services';
import { MatchCardComponent } from '@iptvnator/ui/components';

/**
 * Dashboard matches section: one fixed-height row of exactly 3 full
 * cards, no scrolling and nothing clipped — live matches first, else
 * the nearest upcoming. Refreshes every minute while live/near so
 * the minute, halftime and "starts in" stay real. Renders nothing
 * while loading, when the day is empty, or when the source fails.
 */
@Component({
    selector: 'lib-dashboard-matches',
    imports: [TranslateModule, RouterLink, MatchCardComponent],
    templateUrl: './dashboard-matches.component.html',
    styleUrl: './dashboard-matches.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardMatchesComponent implements OnInit {
    private readonly router = inject(Router);
    private readonly translate = inject(TranslateService);
    private readonly data = inject(MatchesDataService);
    private readonly remindersService = inject(RemindersService);
    private readonly playlists = inject(Store).selectSignal(
        selectAllPlaylistsMeta
    );

    readonly matches = signal<readonly FootballMatch[]>([]);
    /** STRICT: live-now is fixed on top of home too, incl. yesterday. */
    readonly hasLive = signal(false);
    readonly channels = signal<readonly MatchChannel[]>([]);
    readonly reminderIds = computed(
        () => new Set(this.remindersService.reminders().map((r) => r.id))
    );

    private readonly destroyRef = inject(DestroyRef);

    ngOnInit(): void {
        void this.load();
        const timer = setInterval(() => void this.load(true), 60_000);
        this.destroyRef.onDestroy(() => clearInterval(timer));
    }

    channelFor(match: FootballMatch): MatchChannel | null {
        const byBroadcaster = matchBroadcasterChannel(
            match.broadcaster,
            this.channels()
        );
        if (byBroadcaster) return byBroadcaster;
        const league = MATCH_LEAGUES.find((l) => l.id === match.leagueId);
        return league ? suggestChannel(league, this.channels()) : null;
    }

    toggleReminder(match: FootballMatch): void {
        const channel = this.channelFor(match);
        const target = channel
            ? buildXtreamNavigationTarget({
                  playlistId: channel.playlistId,
                  type: 'live',
                  categoryId: channel.categoryId,
                  itemId: channel.streamId,
                  title: channel.name,
              })
            : null;
        this.remindersService.toggle(
            buildMatchReminder(
                match,
                channel,
                channel && target
                    ? {
                          link: target.link,
                          state: target.state,
                          channelName: channel.name,
                      }
                    : undefined,
                (this.translate.currentLang ?? 'ar').startsWith('ar')
            )
        );
    }

    watch(match: FootballMatch): void {
        const channel = this.channelFor(match);
        if (!channel) {
            void this.router.navigate(['/workspace/matches']);
            return;
        }
        const target = buildXtreamNavigationTarget({
            playlistId: channel.playlistId,
            type: 'live',
            categoryId: channel.categoryId,
            itemId: channel.streamId,
            title: channel.name,
        });
        void this.router.navigate(target.link, { state: target.state });
    }

    private async load(quiet = false): Promise<void> {
        try {
            const [result, channels] = await Promise.all([
                this.data.loadDay(0, quiet, (enriched) =>
                    this.applyMatches(enriched.matches)
                ),
                this.data.loadChannels(
                    this.playlists().find((p) => p.serverUrl && p.username)
                ),
            ]);
            this.channels.set(channels);
            if (result.failed) return;
            this.applyMatches(result.matches);
        } catch {
            // Silent: no section rather than a broken home page.
        }
    }

    private applyMatches(matches: readonly FootballMatch[]): void {
        const now = Date.now();
        // Live and near/upcoming important matches; finished only
        // fills the row when nothing else exists today.
        const ranked = rankMatches(matches, now);
        const live = ranked.filter((m) => m.state === 'live');
        const upcoming = ranked
            .filter((m) => m.state === 'upcoming')
            .sort((a, b) => a.kickoffMs - b.kickoffMs);
        // Exactly 3 full cards: live first, then nearest upcoming;
        // finished only fills an otherwise empty row.
        this.hasLive.set(live.length > 0);
        const picked = [...live, ...upcoming].slice(0, 3);
        this.matches.set(picked.length ? picked : ranked.slice(0, 3));
    }
}
