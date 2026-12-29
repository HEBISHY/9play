import {
    readDismissedSubscriptionAlert,
    resolveSubscriptionExpiryAlert,
    subscriptionAlertDayKey,
    subscriptionAlertDismissKey,
    writeDismissedSubscriptionAlert,
} from './subscription-expiry-alert.util';

const NOW_MS = new Date(2026, 11, 29, 10, 0, 0).getTime();
const NOW_SECONDS = NOW_MS / 1000;
const DAY_SECONDS = 86_400;

function activeInDays(days: number) {
    return {
        status: 'active' as const,
        expiresAtSeconds: NOW_SECONDS + days * DAY_SECONDS,
    };
}

describe('resolveSubscriptionExpiryAlert', () => {
    it('stays silent with more than a week left', () => {
        expect(
            resolveSubscriptionExpiryAlert(activeInDays(8), NOW_MS)
        ).toBeNull();
        expect(
            resolveSubscriptionExpiryAlert(activeInDays(281), NOW_MS)
        ).toBeNull();
    });

    it('warns through the last week at the week threshold', () => {
        expect(
            resolveSubscriptionExpiryAlert(activeInDays(7), NOW_MS)
        ).toMatchObject({
            threshold: 'week',
            daysLeft: 7,
        });
        expect(
            resolveSubscriptionExpiryAlert(activeInDays(4), NOW_MS)
        ).toMatchObject({
            threshold: 'week',
            daysLeft: 4,
        });
    });

    it('escalates at three days and on the last day', () => {
        expect(
            resolveSubscriptionExpiryAlert(activeInDays(3), NOW_MS)
        ).toMatchObject({
            threshold: 'three-days',
            daysLeft: 3,
        });
        expect(
            resolveSubscriptionExpiryAlert(activeInDays(2), NOW_MS)
        ).toMatchObject({
            threshold: 'three-days',
            daysLeft: 2,
        });
        expect(
            resolveSubscriptionExpiryAlert(activeInDays(1), NOW_MS)
        ).toMatchObject({
            threshold: 'last-day',
            daysLeft: 1,
        });
        // A few hours left still counts as the last day.
        expect(
            resolveSubscriptionExpiryAlert(
                { status: 'active', expiresAtSeconds: NOW_SECONDS + 3_600 },
                NOW_MS
            )
        ).toMatchObject({ threshold: 'last-day', daysLeft: 1 });
    });

    it('reports an expired subscription, with or without a date', () => {
        expect(
            resolveSubscriptionExpiryAlert(activeInDays(-1), NOW_MS)
        ).toMatchObject({ threshold: 'expired', daysLeft: null });
        expect(
            resolveSubscriptionExpiryAlert(
                { status: 'expired', expiresAtSeconds: null },
                NOW_MS
            )
        ).toEqual({
            threshold: 'expired',
            daysLeft: null,
            expiresAtSeconds: null,
        });
    });

    it('stays silent without truthful expiry facts', () => {
        expect(resolveSubscriptionExpiryAlert(null, NOW_MS)).toBeNull();
        expect(
            resolveSubscriptionExpiryAlert(
                { status: 'unavailable', expiresAtSeconds: null },
                NOW_MS
            )
        ).toBeNull();
        expect(
            resolveSubscriptionExpiryAlert(
                { status: 'active', expiresAtSeconds: null },
                NOW_MS
            )
        ).toBeNull();
    });
});

describe('subscription alert dismissal', () => {
    it('keys a dismissal by source, threshold and local day', () => {
        expect(subscriptionAlertDayKey(NOW_MS)).toBe('2026-12-29');
        const key = subscriptionAlertDismissKey('source-1', 'week', NOW_MS);
        expect(key).toBe('source-1:week:2026-12-29');
        // Same day + same threshold: same key (suppressed after dismiss).
        expect(
            subscriptionAlertDismissKey('source-1', 'week', NOW_MS + 3_600_000)
        ).toBe(key);
        // A stronger threshold the same day is a new alert.
        expect(
            subscriptionAlertDismissKey('source-1', 'three-days', NOW_MS)
        ).not.toBe(key);
        // Tomorrow the same threshold may show again.
        expect(
            subscriptionAlertDismissKey(
                'source-1',
                'week',
                NOW_MS + DAY_SECONDS * 1000
            )
        ).not.toBe(key);
        // Another source is never suppressed by this dismissal.
        expect(
            subscriptionAlertDismissKey('source-2', 'week', NOW_MS)
        ).not.toBe(key);
    });

    it('round-trips through storage and tolerates storage failures', () => {
        const store = new Map<string, string>();
        const storage = {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => void store.set(key, value),
        };
        expect(readDismissedSubscriptionAlert(storage)).toBeNull();
        writeDismissedSubscriptionAlert(storage, 'source-1:week:2026-12-29');
        expect(readDismissedSubscriptionAlert(storage)).toBe(
            'source-1:week:2026-12-29'
        );

        const broken = {
            getItem: () => {
                throw new Error('blocked');
            },
            setItem: () => {
                throw new Error('blocked');
            },
        };
        expect(readDismissedSubscriptionAlert(broken)).toBeNull();
        expect(() =>
            writeDismissedSubscriptionAlert(broken, 'x')
        ).not.toThrow();
        expect(readDismissedSubscriptionAlert(null)).toBeNull();
    });
});
