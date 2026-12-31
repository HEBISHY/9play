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

    it('STRICT: fixed card, one-line names clipped not wrapped', () => {
        const el = render(false);
        const names = [...el.querySelectorAll('.match__team-name')];
        expect(names.length).toBe(2);
        // Full name kept as title; CSS clips the one line.
        expect(names[0].getAttribute('title')).toBe(match.homeName);
    });

    it('STRICT: beIN logo is the name — only the number beside it', () => {
        const el = render(false);
        const bc = el.querySelector('.match__broadcaster');
        expect(bc?.querySelector('.match__channel-logo')).not.toBeNull();
        expect(
            bc?.querySelector('.match__broadcaster-suffix')?.textContent?.trim()
        ).toBe('1');
        expect(bc?.textContent).not.toContain('beIN');
        expect(bc?.getAttribute('aria-label')).toBe('beIN Sport 1');
    });

    it('STRICT: foreign teams in English, symmetric logo over name', () => {
        TestBed.configureTestingModule({
            imports: [MatchCardComponent, TranslateModule.forRoot()],
        });
        const fixture = TestBed.createComponent(MatchCardComponent);
        fixture.componentRef.setInput('match', {
            ...match,
            leagueId: 'eng',
            homeName: 'نيوكاسل يونايتد',
            awayName: 'نوتنجهام فورست',
            homeLogo: 'https://example.test/n.png',
            awayLogo: 'https://example.test/f.png',
        });
        fixture.componentRef.setInput('compact', true);
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        const teams = [...el.querySelectorAll('.match__team')];
        expect(teams[0].textContent).toContain('Newcastle United');
        expect(teams[1].textContent).toContain('Nottingham Forest');
        for (const team of teams) {
            expect(team.firstElementChild?.tagName).toBe('IMG');
            expect(
                team.lastElementChild?.classList.contains('match__team-name')
            ).toBe(true);
        }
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
            homeName: 'الأهلي',
            awayName: 'الزمالك',
        });
        fixture.componentRef.setInput('compact', true);
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        // Logo is the name; full name stays as the label.
        expect(
            el.querySelector('.match__broadcaster')?.getAttribute('aria-label')
        ).toBe('ON Sport');
        expect(el.querySelector('.match__watch')).toBeNull();
    });

    it('STRICT: quality number is never printed beside the logo', () => {
        TestBed.configureTestingModule({
            imports: [MatchCardComponent, TranslateModule.forRoot()],
        });
        const fixture = TestBed.createComponent(MatchCardComponent);
        fixture.componentRef.setInput('match', {
            ...match,
            leagueId: 'egy-cup',
            broadcaster: 'ON Sport 720',
        });
        fixture.componentRef.setInput('compact', false);
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        // «720» beside ON Sport (owner screenshot 2026-12-31) is a
        // quality, not a channel number — nothing beside the logo.
        expect(
            el.querySelector('.match__broadcaster-suffix')
        ).toBeNull();
        // League and broadcaster live in one aligned meta line.
        const meta = el.querySelector('.match__meta');
        expect(meta?.querySelector('.match__league')).not.toBeNull();
        expect(meta?.querySelector('.match__broadcaster')).not.toBeNull();
    });

    it('STRICT: MAX inside the logo is never repeated beside it', () => {
        TestBed.configureTestingModule({
            imports: [MatchCardComponent, TranslateModule.forRoot()],
        });
        const fixture = TestBed.createComponent(MatchCardComponent);
        fixture.componentRef.setInput('match', {
            ...match, leagueId: 'egy-cup', broadcaster: 'ON Sport MAX',
        });
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelector('.match__broadcaster-suffix')).toBeNull();
    });

    it('STRICT: grouped card hides the duplicated competition', () => {
        TestBed.configureTestingModule({
            imports: [MatchCardComponent, TranslateModule.forRoot()],
        });
        const fixture = TestBed.createComponent(MatchCardComponent);
        fixture.componentRef.setInput('match', match);
        fixture.componentRef.setInput('hideLeague', true);
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelector('.match__league')).toBeNull();
    });
});
