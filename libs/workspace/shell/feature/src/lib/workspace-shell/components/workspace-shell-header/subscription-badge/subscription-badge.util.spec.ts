import {
    resolveSubscriptionBadge,
    subscriptionDaysLeftKey,
    SUBSCRIPTION_WARNING_DAYS,
} from './subscription-badge.util';

const NOW_MS = Date.UTC(2026, 11, 22, 12, 0, 0);
const NOW_SECONDS = NOW_MS / 1000;
const DAY_SECONDS = 86_400;

describe('resolveSubscriptionBadge', () => {
    it('shows the remaining days and expiry for an active subscription', () => {
        expect(
            resolveSubscriptionBadge(
                {
                    status: 'active',
                    expiresAtSeconds: NOW_SECONDS + 45 * DAY_SECONDS,
                },
                NOW_MS
            )
        ).toEqual({
            kind: 'active',
            daysLeft: 45,
            expiresAtSeconds: NOW_SECONDS + 45 * DAY_SECONDS,
        });
    });

    it('counts a partial last day as one day left', () => {
        expect(
            resolveSubscriptionBadge(
                { status: 'active', expiresAtSeconds: NOW_SECONDS + 3_600 },
                NOW_MS
            )
        ).toMatchObject({ kind: 'warning', daysLeft: 1 });
    });

    it('warns at exactly the warning threshold and not one day above it', () => {
        expect(
            resolveSubscriptionBadge(
                {
                    status: 'active',
                    expiresAtSeconds:
                        NOW_SECONDS + SUBSCRIPTION_WARNING_DAYS * DAY_SECONDS,
                },
                NOW_MS
            )
        ).toMatchObject({ kind: 'warning', daysLeft: 7 });
        expect(
            resolveSubscriptionBadge(
                {
                    status: 'active',
                    expiresAtSeconds:
                        NOW_SECONDS +
                        (SUBSCRIPTION_WARNING_DAYS + 1) * DAY_SECONDS,
                },
                NOW_MS
            )
        ).toMatchObject({ kind: 'active', daysLeft: 8 });
    });

    it('reports an expiry in the past as expired, keeping its date', () => {
        expect(
            resolveSubscriptionBadge(
                {
                    status: 'active',
                    expiresAtSeconds: NOW_SECONDS - DAY_SECONDS,
                },
                NOW_MS
            )
        ).toEqual({
            kind: 'expired',
            expiresAtSeconds: NOW_SECONDS - DAY_SECONDS,
        });
    });

    it('reports a portal-stated expiry even without a usable date', () => {
        expect(
            resolveSubscriptionBadge(
                { status: 'expired', expiresAtSeconds: null },
                NOW_MS
            )
        ).toEqual({ kind: 'expired', expiresAtSeconds: null });
    });

    it.each([
        ['no answer yet', null],
        [
            'an unreachable portal',
            { status: 'unavailable', expiresAtSeconds: null },
        ],
        [
            'an unlimited or unreported expiry',
            { status: 'active', expiresAtSeconds: null },
        ],
        ['a zero expiry sentinel', { status: 'active', expiresAtSeconds: 0 }],
    ] as const)('shows no badge for %s', (_label, details) => {
        expect(resolveSubscriptionBadge(details, NOW_MS)).toBeNull();
    });
});

describe('subscriptionDaysLeftKey', () => {
    it.each([
        [1, 'WORKSPACE.SHELL.SUBSCRIPTION_DAYS_LEFT_ONE'],
        [2, 'WORKSPACE.SHELL.SUBSCRIPTION_DAYS_LEFT_TWO'],
        [3, 'WORKSPACE.SHELL.SUBSCRIPTION_DAYS_LEFT_FEW'],
        [10, 'WORKSPACE.SHELL.SUBSCRIPTION_DAYS_LEFT_FEW'],
        [11, 'WORKSPACE.SHELL.SUBSCRIPTION_DAYS_LEFT'],
        [365, 'WORKSPACE.SHELL.SUBSCRIPTION_DAYS_LEFT'],
    ])('uses the right plural form for %i days', (days, key) => {
        expect(subscriptionDaysLeftKey(days)).toBe(key);
    });
});
