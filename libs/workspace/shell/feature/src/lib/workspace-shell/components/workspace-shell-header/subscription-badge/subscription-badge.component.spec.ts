import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { PlaylistContextFacade } from '@iptvnator/playlist/shared/util';
import { PortalStatusDetails, PortalStatusService } from '@iptvnator/services';
import { PlaylistMeta } from '@iptvnator/shared/interfaces';
import { SubscriptionBadgeComponent } from './subscription-badge.component';

const DAY_SECONDS = 86_400;
const xtreamPlaylist = {
    _id: 'source-1',
    title: 'Demo source',
    serverUrl: 'https://example.test',
    username: 'demo',
    password: 'demo',
} as PlaylistMeta;

describe('SubscriptionBadgeComponent', () => {
    let fixture: ComponentFixture<SubscriptionBadgeComponent>;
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

    beforeEach(async () => {
        activePlaylist.set(xtreamPlaylist);
        checkPortalStatusDetails.mockReset();
        await TestBed.configureTestingModule({
            imports: [SubscriptionBadgeComponent],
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
        fixture = TestBed.createComponent(SubscriptionBadgeComponent);
    });

    it('shows days left and the expiry date beside the source', async () => {
        const expiresAtSeconds =
            Math.floor(Date.now() / 1000) + 45 * DAY_SECONDS;
        checkPortalStatusDetails.mockResolvedValue({
            status: 'active',
            expiresAtSeconds,
        });

        await settle();

        const badge: HTMLElement = fixture.nativeElement.querySelector(
            '[data-test-id="subscription-badge"]'
        );
        expect(badge).not.toBeNull();
        expect(badge.classList).not.toContain('subscription-badge--warning');
        expect(fixture.componentInstance.view()).toMatchObject({
            kind: 'active',
            daysLeft: 45,
        });
        expect(fixture.componentInstance.expiryDateLabel()).toContain(
            String(new Date(expiresAtSeconds * 1000).getFullYear())
        );
    });

    it('turns into a warning inside the last week', async () => {
        checkPortalStatusDetails.mockResolvedValue({
            status: 'active',
            expiresAtSeconds: Math.floor(Date.now() / 1000) + 3 * DAY_SECONDS,
        });

        await settle();

        expect(
            fixture.nativeElement
                .querySelector('[data-test-id="subscription-badge"]')
                .classList.contains('subscription-badge--warning')
        ).toBe(true);
        expect(fixture.componentInstance.daysLeftKey()).toBe(
            'WORKSPACE.SHELL.SUBSCRIPTION_DAYS_LEFT_FEW'
        );
    });

    it('shows the expired state in red', async () => {
        checkPortalStatusDetails.mockResolvedValue({
            status: 'expired',
            expiresAtSeconds: Math.floor(Date.now() / 1000) - DAY_SECONDS,
        });

        await settle();

        expect(
            fixture.nativeElement
                .querySelector('[data-test-id="subscription-badge"]')
                .classList.contains('subscription-badge--expired')
        ).toBe(true);
    });

    it('shows nothing for an unreported expiry or a non-Xtream source', async () => {
        checkPortalStatusDetails.mockResolvedValue({
            status: 'active',
            expiresAtSeconds: null,
        });
        await settle();
        expect(
            fixture.nativeElement.querySelector(
                '[data-test-id="subscription-badge"]'
            )
        ).toBeNull();

        activePlaylist.set({ _id: 'm3u-1', title: 'List' } as PlaylistMeta);
        await settle();
        expect(
            fixture.nativeElement.querySelector(
                '[data-test-id="subscription-badge"]'
            )
        ).toBeNull();
        expect(checkPortalStatusDetails).toHaveBeenCalledTimes(1);
    });
});
