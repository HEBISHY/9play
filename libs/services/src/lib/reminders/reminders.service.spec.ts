import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { NotificationService } from '../notifications/notification.service';
import { RemindersService } from './reminders.service';
import type { Reminder } from './reminders';

const START = Date.parse('2026-12-31T16:00:00+03:00');
const match: Reminder = {
    id: 'match:zamalek',
    kind: 'match',
    title: 'الزمالك × الشرقية إنبي',
    subtitle: 'ON Sport',
    startMs: START,
    watch: { link: ['/workspace/live'], channelName: 'ON Sport' },
    logos: ['https://example.com/zamalek.png', 'https://example.com/enppi.png'],
};

describe('RemindersService announce (STRICT)', () => {
    const info = jest.fn();
    const showSystemNotification = jest.fn().mockResolvedValue(true);

    function setup(nowMs: number): RemindersService {
        jest.spyOn(Date, 'now').mockReturnValue(nowMs);
        localStorage.clear();
        TestBed.configureTestingModule({
            providers: [
                RemindersService,
                { provide: NotificationService, useValue: { info } },
                {
                    provide: TranslateService,
                    useValue: {
                        instant: (key: string) => `translated:${key}`,
                    },
                },
                { provide: Router, useValue: { navigate: jest.fn() } },
            ],
        });
        return TestBed.inject(RemindersService);
    }

    beforeEach(() => {
        info.mockClear();
        showSystemNotification.mockClear();
        (window as { electron?: unknown }).electron = {
            showSystemNotification,
        };
    });

    afterEach(() => {
        jest.restoreAllMocks();
        delete (window as { electron?: unknown }).electron;
        TestBed.resetTestingModule();
    });

    it('STRICT: enabling the bell inside the lead window notifies at once, in-app and via the OS bridge', () => {
        const service = setup(START - 8 * 60_000);
        service.start();
        expect(info).not.toHaveBeenCalled();

        expect(service.toggle(match)).toBe(true);

        expect(info).toHaveBeenCalledTimes(1);
        expect(info.mock.calls[0][0]).toBe('REMINDERS.MATCH_SOON');
        expect(showSystemNotification).toHaveBeenCalledTimes(1);
        expect(showSystemNotification).toHaveBeenCalledWith({
            title: 'الزمالك × الشرقية إنبي',
            body: 'translated:REMINDERS.MATCH_SOON',
            logos: [
                'https://example.com/zamalek.png',
                'https://example.com/enppi.png',
            ],
            watch: { link: ['/workspace/live'], state: undefined },
        });
    });

    it('STRICT: a due reminder fires exactly once across repeated checks', () => {
        const service = setup(START - 8 * 60_000);
        service.toggle(match);
        service.start();
        service.setLeadMinutes(10);
        expect(info).toHaveBeenCalledTimes(1);
        expect(showSystemNotification).toHaveBeenCalledTimes(1);
    });

    it('enabling before the lead window stays silent until due', () => {
        const service = setup(START - 30 * 60_000);
        service.start();
        expect(service.toggle(match)).toBe(true);
        expect(info).not.toHaveBeenCalled();
        expect(showSystemNotification).not.toHaveBeenCalled();
    });

    it('toggling off never notifies', () => {
        const service = setup(START - 8 * 60_000);
        service.toggle(match);
        info.mockClear();
        showSystemNotification.mockClear();
        expect(service.toggle(match)).toBe(false);
        expect(info).not.toHaveBeenCalled();
        expect(showSystemNotification).not.toHaveBeenCalled();
    });
});
