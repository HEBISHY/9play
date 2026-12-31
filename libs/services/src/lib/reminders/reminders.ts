/**
 * 9PLAY reminders (round 5): one engine for match and EPG-programme
 * reminders. Pure logic only — persistence, timers and notifications live
 * in `reminders.service.ts`.
 *
 * STRICT rules (docs/9play-strict-rules.md §6):
 * - A reminder fires exactly once, inside its lead window; if the app was
 *   closed at lead time it still fires shortly after start (grace), never
 *   hours later.
 * - Toggling the same item off removes it; nothing fires after removal.
 * - Expired reminders are pruned, never accumulated forever.
 */

export type ReminderKind = 'match' | 'program';

export interface ReminderWatchTarget {
    /** Router link segments, built by the caller (HD channel for matches). */
    readonly link: readonly string[];
    readonly state?: unknown;
    readonly channelName: string;
}

export interface Reminder {
    readonly id: string;
    readonly kind: ReminderKind;
    /** What starts: "الأهلي × الزمالك" or the programme title. */
    readonly title: string;
    /** Channel / competition name shown under the title. */
    readonly subtitle: string;
    readonly startMs: number;
    readonly firedAtMs?: number;
    readonly watch?: ReminderWatchTarget;
    /** Team logo URLs for the tray notification (matches only). */
    readonly logos?: readonly string[];
    /** Competition logo URL for the tray notification (matches only). */
    readonly leagueLogo?: string;
}

export const REMINDER_LEAD_OPTIONS_MINUTES = [5, 10, 15, 30, 60] as const;
export const REMINDER_DEFAULT_LEAD_MINUTES = 10;
/** App closed at lead time: still remind this long after the start. */
export const REMINDER_GRACE_MS = 15 * 60_000;
/** Prune reminders whose start is this far in the past. */
export const REMINDER_PRUNE_AFTER_MS = 60 * 60_000;

export function normalizeLeadMinutes(value: unknown): number {
    return (REMINDER_LEAD_OPTIONS_MINUTES as readonly number[]).includes(
        value as number
    )
        ? (value as number)
        : REMINDER_DEFAULT_LEAD_MINUTES;
}

/** Due now: inside [start-lead, start+grace], not fired yet. */
export function dueReminders(
    reminders: readonly Reminder[],
    nowMs: number,
    leadMinutes: number
): Reminder[] {
    const leadMs = normalizeLeadMinutes(leadMinutes) * 60_000;
    return reminders
        .filter(
            (r) =>
                r.firedAtMs === undefined &&
                nowMs >= r.startMs - leadMs &&
                nowMs <= r.startMs + REMINDER_GRACE_MS
        )
        .sort((a, b) => a.startMs - b.startMs);
}

export function pruneReminders(
    reminders: readonly Reminder[],
    nowMs: number
): Reminder[] {
    return reminders.filter(
        (r) => r.startMs + REMINDER_PRUNE_AFTER_MS >= nowMs
    );
}

/** Toggle by id: present → removed, absent → added. Returns the new list. */
export function toggleReminder(
    reminders: readonly Reminder[],
    reminder: Reminder
): Reminder[] {
    return reminders.some((r) => r.id === reminder.id)
        ? reminders.filter((r) => r.id !== reminder.id)
        : [...reminders, reminder];
}

export function markFired(
    reminders: readonly Reminder[],
    ids: ReadonlySet<string>,
    nowMs: number
): Reminder[] {
    return reminders.map((r) =>
        ids.has(r.id) ? { ...r, firedAtMs: nowMs } : r
    );
}

/** Validate persisted JSON; anything malformed is dropped, never crashes. */
export function parseReminders(raw: string | null): Reminder[] {
    try {
        const parsed: unknown = JSON.parse(raw ?? '[]');
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(isReminder);
    } catch {
        return [];
    }
}

function isReminder(value: unknown): value is Reminder {
    if (typeof value !== 'object' || value === null) return false;
    const r = value as Record<string, unknown>;
    return (
        typeof r['id'] === 'string' &&
        (r['kind'] === 'match' || r['kind'] === 'program') &&
        typeof r['title'] === 'string' &&
        typeof r['subtitle'] === 'string' &&
        typeof r['startMs'] === 'number' &&
        Number.isFinite(r['startMs'])
    );
}

/** Stable id for an EPG programme reminder. */
export function programReminderId(
    channelName: string,
    title: string,
    startMs: number
): string {
    return `program:${channelName}:${startMs}:${title}`;
}
