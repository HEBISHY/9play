import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    input,
    output,
} from '@angular/core';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import {
    arabicTeamName,
    MATCH_LEAGUES,
    matchImportance,
    type FootballMatch,
    type MatchChannel,
} from '@iptvnator/services';

/**
 * One football match card, shared by the matches page and the
 * dashboard section: club logos, score/minute or kickoff, the
 * broadcaster with its logo from the user's own subscription channel
 * (stream_icon) when matched — otherwise the broadcaster name as text,
 * never a fake logo — the commentator when announced, and Watch.
 */
@Component({
    selector: 'lib-match-card',
    imports: [TranslateModule],
    templateUrl: './match-card.component.html',
    styleUrl: './match-card.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MatchCardComponent {
    private readonly translate = inject(TranslateService);

    readonly match = input.required<FootballMatch>();
    /** Subscription channel matched to the broadcaster, if any. */
    readonly channel = input<MatchChannel | null>(null);
    readonly showReminder = input(false);
    /** Compact stacked card for the dashboard row; wide row otherwise. */
    readonly compact = input(false);
    readonly reminderOn = input(false);
    readonly watch = output<FootballMatch>();
    readonly reminderToggled = output<FootballMatch>();

    readonly isArabic = computed(() =>
        (this.translate.currentLang ?? 'ar').startsWith('ar')
    );
    readonly leagueName = computed(() => {
        const league = MATCH_LEAGUES.find((l) => l.id === this.match().leagueId);
        if (!league) return '';
        return this.isArabic() ? league.nameAr : league.nameEn;
    });
    readonly broadcasterLabel = computed(
        () => this.match().broadcaster || this.channel()?.name || ''
    );

    readonly stars = computed(() => {
        const importance = matchImportance(this.match());
        return importance >= 78 ? '★★★' : importance >= 58 ? '★★' : '★';
    });

    teamName(name: string): string {
        return this.isArabic() ? arabicTeamName(name) : name;
    }

    timeLabel(): string {
        return new Intl.DateTimeFormat(this.isArabic() ? 'ar-EG' : 'en-GB', {
            hour: 'numeric',
            minute: '2-digit',
        }).format(new Date(this.match().kickoffMs));
    }
}
