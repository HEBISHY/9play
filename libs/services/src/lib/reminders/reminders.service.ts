import { inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { NotificationService } from '../notifications/notification.service';
import {
    dueReminders,
    markFired,
    normalizeLeadMinutes,
    parseReminders,
    pruneReminders,
    toggleReminder,
    type Reminder,
} from './reminders';

const REMINDERS_STORAGE = '9play.reminders.v1';
const LEAD_STORAGE = '9play.reminders.leadMinutes';
const CHECK_MS = 30_000;

/**
 * App-wide reminder engine (round 5): match and EPG-programme reminders
 * fire wherever the user is in the app — not only on the matches page —
 * as a system notification (when permitted) plus a sticky in-app toast
 * whose Watch button opens the stored HD channel. Works while the app
 * runs, including minimized; a closed app cannot remind (documented).
 */
@Injectable({ providedIn: 'root' })
export class RemindersService {
    // Optional so presentational EPG specs can construct the service
    // without the full app shell; in the app all three are present.
    private readonly notifications = inject(NotificationService, {
        optional: true,
    });
    private readonly translate = inject(TranslateService, { optional: true });
    private readonly router = inject(Router, { optional: true });

    readonly reminders = signal<readonly Reminder[]>(
        pruneReminders(
            parseReminders(localStorage.getItem(REMINDERS_STORAGE)),
            Date.now()
        )
    );
    readonly leadMinutes = signal(
        normalizeLeadMinutes(
            Number(localStorage.getItem(LEAD_STORAGE) ?? NaN)
        )
    );

    private timer?: ReturnType<typeof setInterval>;

    /** Start the app-wide check; call once from the root component. */
    start(): void {
        if (this.timer) return;
        this.check();
        this.timer = setInterval(() => this.check(), CHECK_MS);
    }

    has(id: string): boolean {
        return this.reminders().some((r) => r.id === id);
    }

    /** Toggle one reminder; asks for notification permission on enable. */
    toggle(reminder: Reminder): boolean {
        const next = toggleReminder(this.reminders(), reminder);
        this.reminders.set(next);
        this.persist();
        const enabled = next.some((r) => r.id === reminder.id);
        if (enabled) this.requestPermission();
        return enabled;
    }

    setLeadMinutes(minutes: number): void {
        const lead = normalizeLeadMinutes(minutes);
        this.leadMinutes.set(lead);
        localStorage.setItem(LEAD_STORAGE, String(lead));
        this.check();
    }

    private check(): void {
        const now = Date.now();
        const pruned = pruneReminders(this.reminders(), now);
        const due = dueReminders(pruned, now, this.leadMinutes());
        if (due.length === 0) {
            if (pruned.length !== this.reminders().length) {
                this.reminders.set(pruned);
                this.persist();
            }
            return;
        }
        this.reminders.set(
            markFired(pruned, new Set(due.map((r) => r.id)), now)
        );
        this.persist();
        for (const reminder of due) this.announce(reminder, now);
    }

    private announce(reminder: Reminder, now: number): void {
        const minutes = Math.max(
            0,
            Math.round((reminder.startMs - now) / 60_000)
        );
        const key =
            reminder.kind === 'match'
                ? 'REMINDERS.MATCH_SOON'
                : 'REMINDERS.PROGRAM_SOON';
        const params = {
            title: reminder.title,
            channel: reminder.subtitle,
            minutes,
        };
        this.notifications?.info(key, params, {
            duration: 'sticky',
            action: reminder.watch
                ? {
                      labelKey: 'MATCHES.WATCH',
                      run: () => {
                          void this.router?.navigate(
                              [...(reminder.watch?.link ?? [])],
                              { state: reminder.watch?.state as Record<string, unknown> }
                          );
                      },
                  }
                : undefined,
        });
        if (
            'Notification' in window &&
            Notification.permission === 'granted'
        ) {
            const notification = new Notification('9PLAY', {
                body: this.translate?.instant(key, params) ?? reminder.title,
            });
            notification.onclick = () => window.focus();
        }
    }

    private requestPermission(): void {
        if (
            'Notification' in window &&
            Notification.permission === 'default'
        ) {
            void Notification.requestPermission().catch(() => undefined);
        }
    }

    private persist(): void {
        localStorage.setItem(
            REMINDERS_STORAGE,
            JSON.stringify(this.reminders())
        );
    }
}
