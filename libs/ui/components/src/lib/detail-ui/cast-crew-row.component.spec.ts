import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import type { TmdbEnrichedCastMember } from '@iptvnator/shared/interfaces';
import {
    CAST_CREW_PHOTO_RETRY_MS,
    CastCrewRowComponent,
} from './cast-crew-row.component';

const ACTOR: TmdbEnrichedCastMember = {
    name: 'Ada Vance',
    character: 'Captain',
    tmdbPersonId: 501,
} as TmdbEnrichedCastMember;

describe('CastCrewRowComponent', () => {
    let fixture: ComponentFixture<CastCrewRowComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [CastCrewRowComponent, TranslateModule.forRoot()],
        }).compileComponents();
        fixture = TestBed.createComponent(CastCrewRowComponent);
        fixture.componentRef.setInput('cast', [ACTOR]);
    });

    function person(): HTMLElement {
        const element = (fixture.nativeElement as HTMLElement).querySelector(
            '.person'
        );
        expect(element).not.toBeNull();
        return element as HTMLElement;
    }

    it('offers a person with a TMDB id as a button that opens the actor page', () => {
        const personSelected = jest.fn();
        fixture.componentInstance.personSelected.subscribe(personSelected);
        fixture.detectChanges();

        expect(person().getAttribute('role')).toBe('button');
        expect(person().getAttribute('tabindex')).toBe('0');
        person().click();
        expect(personSelected).toHaveBeenCalledWith(ACTOR);
    });

    it('re-words the director role after a runtime language switch', () => {
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { XTREAM: { DIRECTOR: 'Director' } });
        translate.setTranslation('ru', { XTREAM: { DIRECTOR: 'Режиссёр' } });
        translate.use('en');
        fixture.componentRef.setInput('directors', [
            { name: 'Lee Park' } as TmdbEnrichedCastMember,
        ]);
        fixture.detectChanges();
        const role = () =>
            (fixture.nativeElement as HTMLElement)
                .querySelector('.person__role')
                ?.textContent?.trim();

        expect(role()).toBe('Director');

        translate.use('ru');
        fixture.detectChanges();

        expect(role()).toBe('Режиссёр');
    });

    it('shows the profile photo without a referrer, initials on failure, then retries after the cooldown', () => {
        jest.useFakeTimers();
        try {
            const photoUrl = 'https://example.test/profiles/ada-vance.jpg';
            fixture.componentRef.setInput('cast', [
                { ...ACTOR, profileUrl: photoUrl },
            ]);
            fixture.detectChanges();

            const avatar = () =>
                (fixture.nativeElement as HTMLElement).querySelector(
                    '.person__avatar'
                );
            const img = avatar() as HTMLImageElement;
            expect(img.tagName).toBe('IMG');
            expect(img.getAttribute('src')).toBe(photoUrl);
            expect(img.getAttribute('referrerpolicy')).toBe('no-referrer');

            img.dispatchEvent(new Event('error'));
            fixture.detectChanges();

            // Bench, don't ban: initials while benched, photo retried
            // once the cooldown ends instead of staying letter-only.
            expect(avatar()?.tagName).not.toBe('IMG');
            expect(avatar()?.textContent?.trim()).toBe('AV');

            jest.advanceTimersByTime(CAST_CREW_PHOTO_RETRY_MS);
            fixture.detectChanges();

            expect(avatar()?.tagName).toBe('IMG');
            expect(avatar()?.getAttribute('src')).toBe(photoUrl);
        } finally {
            jest.useRealTimers();
        }
    });

    it('renders plain entries for a host without an actor page', () => {
        const personSelected = jest.fn();
        fixture.componentInstance.personSelected.subscribe(personSelected);
        fixture.componentRef.setInput('interactive', false);
        fixture.detectChanges();

        // A focusable button that does nothing would mislead mouse and
        // keyboard users alike.
        expect(person().getAttribute('role')).toBeNull();
        expect(person().getAttribute('tabindex')).toBeNull();
        expect(person().classList.contains('person--clickable')).toBe(false);
        person().click();
        expect(personSelected).not.toHaveBeenCalled();
    });
});
