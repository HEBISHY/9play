import type { PortalStatusDetails } from '@iptvnator/services';
import { resolveSubscriptionBadge } from '../workspace-shell-header/subscription-badge/subscription-badge.util';

/**
 * Escalation steps for the subscription-expiry alert. `week` covers the
 * last week, `three-days` and `last-day` are progressively stronger, and
 * `expired` is the final state. Above a week there is no alert at all.
 */
export type SubscriptionExpiryThreshold =
    'week' | 'three-days' | 'last-day' | 'expired';

export interface SubscriptionExpiryAlertView {
    threshold: SubscriptionExpiryThreshold;
    /** Whole days left (partial last day counts as 1); null once expired. */
    daysLeft: number | null;
    expiresAtSeconds: number | null;
}

/**
 * Turns the same cached Xtream account facts the header badge uses into
 * an alert decision. Returns null when there is nothing to warn about:
 * more than a week left, no reported expiry, or the portal did not
 * answer — never an invented countdown.
 */
export function resolveSubscriptionExpiryAlert(
    details: PortalStatusDetails | null | undefined,
    nowMs: number
): SubscriptionExpiryAlertView | null {
    const badge = resolveSubscriptionBadge(details, nowMs);
    if (!badge || badge.kind === 'active') {
        return null;
    }
    if (badge.kind === 'expired') {
        return {
            threshold: 'expired',
            daysLeft: null,
            expiresAtSeconds: badge.expiresAtSeconds,
        };
    }
    return {
        threshold:
            badge.daysLeft <= 1
                ? 'last-day'
                : badge.daysLeft <= 3
                  ? 'three-days'
                  : 'week',
        daysLeft: badge.daysLeft,
        expiresAtSeconds: badge.expiresAtSeconds,
    };
}

/** Local calendar day (`YYYY-MM-DD`) — the alert repeats at most daily. */
export function subscriptionAlertDayKey(nowMs: number): string {
    const date = new Date(nowMs);
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * Identity of one alert showing: source + threshold + local day. A
 * dismissal suppresses exactly this key, so the same threshold does not
 * nag again today, while a stronger threshold (or tomorrow) shows again.
 */
export function subscriptionAlertDismissKey(
    sourceId: string,
    threshold: SubscriptionExpiryThreshold,
    nowMs: number
): string {
    return `${sourceId}:${threshold}:${subscriptionAlertDayKey(nowMs)}`;
}

export const SUBSCRIPTION_ALERT_DISMISSED_STORAGE_KEY =
    '9play:subscription-expiry-alert:dismissed';

/** Reads the dismissed alert key; any storage failure means "show". */
export function readDismissedSubscriptionAlert(
    storage: Pick<Storage, 'getItem'> | null | undefined
): string | null {
    try {
        return (
            storage?.getItem(SUBSCRIPTION_ALERT_DISMISSED_STORAGE_KEY) ?? null
        );
    } catch {
        return null;
    }
}

/** Persists a dismissal; failure only means the alert may reappear. */
export function writeDismissedSubscriptionAlert(
    storage: Pick<Storage, 'setItem'> | null | undefined,
    dismissKey: string
): void {
    try {
        storage?.setItem(SUBSCRIPTION_ALERT_DISMISSED_STORAGE_KEY, dismissKey);
    } catch {
        // Private-mode/quota errors must never break the shell.
    }
}
