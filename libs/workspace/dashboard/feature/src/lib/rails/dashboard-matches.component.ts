import {
    ChangeDetectionStrategy,
    Component,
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
    MATCH_LEAGUES,
    matchBroadcasterChannel,
    MatchesDataService,
    rankMatches,
    suggestChannel,
    type FootballMatch,
    type MatchChannel,
} from '@iptvnator/services';
import { MatchCardComponent } from '@iptvnator/ui/components';

/**
 * Dashboard matches section: the most important matches, live now or
 * starting soon, same ranked order and card as the matches page.
 * Renders nothing while loading, when the day is empty, or when the
 * source fails — the home page never shows a matches error.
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
    private readonly playlists = inject(Store).selectSignal(
        selectAllPlaylistsMeta
    );

    readonly matches = signal<readonly FootballMatch[]>([]);
    readonly channels = signal<readonly MatchChannel[]>([]);

    ngOnInit(): void {
        void this.load();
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

    private async load(): Promise<void> {
        try {
            const [result, channels] = await Promise.all([
                this.data.loadDay(0, false, (enriched) =>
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
        const relevant = ranked.filter(
            (m) =>
                m.state === 'live' ||
                (m.state === 'upcoming' && m.kickoffMs - now < 12 * 3600_000)
        );
        this.matches.set((relevant.length ? relevant : ranked).slice(0, 6));
    }
}
