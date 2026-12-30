import {
    dueReminders,
    markFired,
    normalizeLeadMinutes,
    parseReminders,
    programReminderId,
    pruneReminders,
    toggleReminder,
    type Reminder,
} from './reminders';

const START = Date.parse('2026-12-30T20:00:00+03:00');
const match: Reminder = {
    id: 'match:1',
    kind: 'match',
    title: 'الأهلي × الزمالك',
    subtitle: 'الدوري المصري',
    startMs: START,
};
const at = (minutesFromStart: number) => START + minutesFromStart * 60_000;

describe('reminders engine (STRICT)', () => {
    it('fires inside the configured lead window only', () => {
        expect(dueReminders([match], at(-11), 10)).toEqual([]);
        expect(dueReminders([match], at(-10), 10)).toEqual([match]);
        expect(dueReminders([match], at(-30), 30)).toEqual([match]);
        expect(dueReminders([match], at(-31), 30)).toEqual([]);
    });

    it('STRICT: fires exactly once, never twice', () => {
        const fired = markFired([match], new Set(['match:1']), at(-10));
        expect(dueReminders(fired, at(-9), 10)).toEqual([]);
        expect(dueReminders(fired, at(0), 10)).toEqual([]);
    });

    it('app closed at lead time: still fires shortly after start, not hours later', () => {
        expect(dueReminders([match], at(10), 10)).toEqual([match]);
        expect(dueReminders([match], at(16), 10)).toEqual([]);
    });

    it('STRICT: toggled-off reminder never fires', () => {
        const off = toggleReminder([match], match);
        expect(off).toEqual([]);
        expect(dueReminders(off, at(-5), 10)).toEqual([]);
        expect(toggleReminder(off, match)).toEqual([match]);
    });

    it('prunes expired reminders and keeps upcoming ones', () => {
        const later = { ...match, id: 'match:2', startMs: at(180) };
        expect(pruneReminders([match, later], at(61))).toEqual([later]);
        expect(pruneReminders([match], at(59))).toEqual([match]);
    });

    it('lead minutes are clamped to the offered options', () => {
        expect(normalizeLeadMinutes(15)).toBe(15);
        expect(normalizeLeadMinutes(7)).toBe(10);
        expect(normalizeLeadMinutes('x')).toBe(10);
        expect(normalizeLeadMinutes(undefined)).toBe(10);
    });

    it('malformed persisted data is dropped, never crashes', () => {
        expect(parseReminders(null)).toEqual([]);
        expect(parseReminders('not json')).toEqual([]);
        expect(parseReminders('{"a":1}')).toEqual([]);
        expect(
            parseReminders(JSON.stringify([match, { id: 3 }, null]))
        ).toEqual([match]);
    });

    it('programme ids are stable per channel, title and start', () => {
        expect(programReminderId('ON Sport', 'برنامج', START)).toBe(
            programReminderId('ON Sport', 'برنامج', START)
        );
        expect(programReminderId('ON Sport', 'برنامج', START)).not.toBe(
            programReminderId('ON Sport', 'برنامج', START + 60_000)
        );
    });
});
