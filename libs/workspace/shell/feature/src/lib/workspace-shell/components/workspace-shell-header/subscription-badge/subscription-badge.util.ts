import type { PortalStatusDetails } from '@iptvnator/services';

/** Days at or below which the header badge turns into a warning. */
export const SUBSCRIPTION_WARNING_DAYS = 7;

const SECONDS_PER_DAY = 86_400;

export type SubscriptionBadgeView =
    | {
          kind: 'active' | 'warning';
          daysLeft: number;
          expiresAtSeconds: number;
      }
    | { kind: 'expired'; expiresAtSeconds: number | null };

/**
 * Turns the Xtream account facts (`user_info.exp_date`, already parsed to
 * unix seconds by PortalStatusService) into what the header badge shows.
 *
 * Returns null — no badge at all — when there is nothing truthful to show:
 * the portal did not answer, or it reported no expiration. Xtream panels
 * answer `exp_date: 0`/absent both for unlimited accounts and for accounts
 * whose expiry they simply do not report, and the two cannot be told apart,
 * so neither gets an invented day count or an "unlimited" claim.
 */
export function resolveSubscriptionBadge(
    details: PortalStatusDetails | null | undefined,
    nowMs: number
): SubscriptionBadgeView | null {
    if (!details || details.status === 'unavailable') {
        return null;
    }

    const expiresAtSeconds =
        details.expiresAtSeconds !== null && details.expiresAtSeconds > 0
            ? details.expiresAtSeconds
            : null;

    if (details.status === 'expired') {
        return { kind: 'expired', expiresAtSeconds };
    }
    if (expiresAtSeconds === null) {
        return null;
    }

    const secondsLeft = expiresAtSeconds - nowMs / 1000;
    if (secondsLeft <= 0) {
        return { kind: 'expired', expiresAtSeconds };
    }

    // Ceil, matching the dashboard source-card badge: a subscription with
    // a few hours left still has that last day to run.
    const daysLeft = Math.ceil(secondsLeft / SECONDS_PER_DAY);
    return {
        kind: daysLeft <= SUBSCRIPTION_WARNING_DAYS ? 'warning' : 'active',
        daysLeft,
        expiresAtSeconds,
    };
}

/** Translation key for the remaining-days line, with Arabic plural forms. */
export function subscriptionDaysLeftKey(daysLeft: number): string {
    if (daysLeft === 1) {
        return 'WORKSPACE.SHELL.SUBSCRIPTION_DAYS_LEFT_ONE';
    }
    if (daysLeft === 2) {
        return 'WORKSPACE.SHELL.SUBSCRIPTION_DAYS_LEFT_TWO';
    }
    if (daysLeft >= 3 && daysLeft <= 10) {
        return 'WORKSPACE.SHELL.SUBSCRIPTION_DAYS_LEFT_FEW';
    }
    return 'WORKSPACE.SHELL.SUBSCRIPTION_DAYS_LEFT';
}
