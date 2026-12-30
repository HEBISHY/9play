import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import type { FootballMatch } from '@iptvnator/services';
import { MatchCardComponent } from './match-card.component';

const match: FootballMatch = {
    id: 'm1',
    leagueId: 'egy',
    kickoffMs: Date.now() + 3600_000,
    state: 'upcoming',
    minute: '',
    homeName: 'سيراميكا كليوباترا للاستثمار الرياضي',
    awayName: 'مانشستر يونايتد لكرة القدم',
    homeLogo: '',
    awayLogo: '',
    homeScore: null,
    awayScore: null,
    broadcaster: 'beIN Sport 1',
    commentator: '',
    leagueName: 'الدوري المصري الممتاز',
};

describe('MatchCardComponent reminder bell', () => {
    let fixtureRef: { detectChanges(): void } | null = null;
    function render(reminderOn: boolean) {
        TestBed.configureTestingModule({
            imports: [MatchCardComponent, TranslateModule.forRoot()],
        });
        const fixture = TestBed.createComponent(MatchCardComponent);
        fixture.componentRef.setInput('match', match);
        fixture.componentRef.setInput('compact', true);
        fixture.componentRef.setInput('showReminder', true);
        fixture.componentRef.setInput('reminderOn', reminderOn);
        fixture.detectChanges();
        fixtureRef = fixture;
        return fixture.nativeElement as HTMLElement;
    }

    it('STRICT: shows a clear SVG bell, never importance stars', () => {
        const el = render(false);
        const bell = el.querySelector('.match__bell');
        expect(bell).not.toBeNull();
        expect(bell?.querySelector('svg')).not.toBeNull();
        expect(bell?.getAttribute('aria-pressed')).toBe('false');
        expect(el.textContent).not.toContain('★');
        expect(el.querySelector('.match__stars')).toBeNull();
    });

    it('STRICT: active reminder is pressed and marked on', () => {
        const el = render(true);
        const bell = el.querySelector('.match__bell');
        expect(bell?.classList.contains('on')).toBe(true);
        expect(bell?.getAttribute('aria-pressed')).toBe('true');
    });

    it('STRICT: dark theme card shows the light beIN logo variant', () => {
        document.body.classList.add('dark-theme');
        try {
            const el = render(false);
            const img = el.querySelector<HTMLImageElement>(
                '.match__channel-logo'
            );
            expect(img?.getAttribute('src')).toBe(
                'assets/channel-logos/bein-sports-dark-theme.svg'
            );
        } finally {
            document.body.classList.remove('dark-theme');
        }
    });

    it('STRICT: failed channel logo becomes a name badge, never broken', () => {
        const el = render(false);
        const img = el.querySelector<HTMLImageElement>(
            '.match__channel-logo'
        );
        img?.dispatchEvent(new Event('error'));
        fixtureRef?.detectChanges();
        expect(el.querySelector('.match__channel-logo')).toBeNull();
        expect(el.querySelector('.match__channel-badge')).not.toBeNull();
    });

    it('STRICT: longest team names render whole inside the card', () => {
        const el = render(false);
        const names = [...el.querySelectorAll('.match__team span')].map(
            (s) => s.textContent?.trim()
        );
        expect(names).toContain(match.homeName);
        expect(names).toContain(match.awayName);
    });

    it('STRICT: Egypt Cup without broadcaster shows ON Sport, no Watch', () => {
        TestBed.configureTestingModule({
            imports: [MatchCardComponent, TranslateModule.forRoot()],
        });
        const fixture = TestBed.createComponent(MatchCardComponent);
        fixture.componentRef.setInput('match', {
            ...match,
            leagueId: 'egy-cup',
            broadcaster: '',
            homeName: 'نيوكاسل يونايتد',
            awayName: 'نوتنجهام فورست',
        });
        fixture.componentRef.setInput('compact', true);
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        expect(el.textContent).toContain('ON Sport');
        expect(el.querySelector('.match__watch')).toBeNull();
        expect(el.textContent).toContain('نيوكاسل يونايتد');
        expect(el.textContent).toContain('نوتنجهام فورست');
    });
});
