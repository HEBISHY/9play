import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { PlaylistContextFacade } from '@iptvnator/playlist/shared/util';
import { PortalStatusDetails, PortalStatusService } from '@iptvnator/services';
import { PlaylistMeta } from '@iptvnator/shared/interfaces';
import { SubscriptionExpiryAlertComponent } from './subscription-expiry-alert.component';
import { SUBSCRIPTION_ALERT_DISMISSED_STORAGE_KEY } from './subscription-expiry-alert.util';

const DAY_SECONDS = 86_400;
const xtreamPlaylist = {
    _id: 'source-1',
    title: 'Demo source',
    serverUrl: 'https://example.test',
    username: 'demo',
    password: 'demo',
} as PlaylistMeta;

describe('SubscriptionExpiryAlertComponent', () => {
    let fixture: ComponentFixture<SubscriptionExpiryAlertComponent>;
    const activePlaylist = signal<PlaylistMeta | null>(xtreamPlaylist);
    const checkPortalStatusDetails = jest.fn<
        Promise<PortalStatusDetails>,
        unknown[]
    >();

    const settle = async () => {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    const banner = (): HTMLElement | null =>
        fixture.nativeElement.querySelector(
            '[data-test-id="subscription-expiry-alert"]'
        );

    beforeEach(async () => {
        localStorage.removeItem(SUBSCRIPTION_ALERT_DISMISSED_STORAGE_KEY);
        activePlaylist.set(xtreamPlaylist);
        checkPortalStatusDetails.mockReset();
        await TestBed.configureTestingModule({
            imports: [SubscriptionExpiryAlertComponent],
            providers: [
                {
                    provide: PlaylistContextFacade,
                    useValue: { activePlaylist },
                },
                {
                    provide: PortalStatusService,
                    useValue: { checkPortalStatusDetails },
                },
                {
                    provide: TranslateService,
                    useValue: {
                        instant: (key: string) => key,
                        get: (key: string) => of(key),
                        stream: (key: string) => of(key),
                        onLangChange: of(null),
                        onTranslationChange: of(null),
                        onDefaultLangChange: of(null),
                        currentLang: 'en',
                        defaultLang: 'en',
                    },
                },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(SubscriptionExpiryAlertComponent);
    });

    it('warns inside the last week with source, days and date', async () => {
        checkPortalStatusDetails.mockResolvedValue({
            status: 'active',
            expiresAtSeconds: Math.floor(Date.now() / 1000) + 5 * DAY_SECONDS,
        });

        await settle();

        expect(banner()).not.toBeNull();
        expect(fixture.componentInstance.view()).toMatchObject({
            threshold: 'week',
            daysLeft: 5,
        });
        expect(fixture.componentInstance.sourceName()).toBe('Demo source');
        expect(fixture.componentInstance.expiryDateLabel()).toBeTruthy();
    });

    it('stays silent with more than a week left', async () => {
        checkPortalStatusDetails.mockResolvedValue({
            status: 'active',
            expiresAtSeconds: Math.floor(Date.now() / 1000) + 30 * DAY_SECONDS,
        });

        await settle();

        expect(banner()).toBeNull();
    });

    it('dismissing hides it and persists for the day', async () => {
        checkPortalStatusDetails.mockResolvedValue({
            status: 'active',
            expiresAtSeconds: Math.floor(Date.now() / 1000) + 2 * DAY_SECONDS,
        });
        await settle();
        expect(banner()).not.toBeNull();
        expect(banner()?.classList).toContain('expiry-alert--strong');

        fixture.nativeElement
            .querySelector('[data-test-id="subscription-expiry-alert-dismiss"]')
            .click();
        fixture.detectChanges();

        expect(banner()).toBeNull();
        expect(
            localStorage.getItem(SUBSCRIPTION_ALERT_DISMISSED_STORAGE_KEY)
        ).toContain('source-1:three-days:');
    });

    it('shows the expired state in red', async () => {
        checkPortalStatusDetails.mockResolvedValue({
            status: 'expired',
            expiresAtSeconds: Math.floor(Date.now() / 1000) - DAY_SECONDS,
        });

        await settle();

        expect(banner()).not.toBeNull();
        expect(banner()?.classList).toContain('expiry-alert--expired');
        expect(fixture.componentInstance.view()).toMatchObject({
            threshold: 'expired',
            daysLeft: null,
        });
    });
});
