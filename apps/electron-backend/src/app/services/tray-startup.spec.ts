jest.mock('electron', () => ({
    app: { isPackaged: true, setLoginItemSettings: jest.fn() },
    BrowserWindow: jest.fn(),
    Menu: { buildFromTemplate: jest.fn((t) => t) },
    nativeImage: { createFromPath: jest.fn() },
    screen: { getDisplayNearestPoint: jest.fn() },
    Tray: jest.fn(),
}));
jest.mock('./store.service', () => ({
    OPEN_AT_LOGIN: 'OPEN_AT_LOGIN',
    store: { get: jest.fn(() => undefined), set: jest.fn() },
}));

import { app } from 'electron';
import {
    applyOpenAtLogin,
    HIDDEN_LAUNCH_ARG,
    shouldHideOnClose,
    shouldStartHidden,
} from './tray-startup';
import {
    normalizePayload,
    notificationHtml,
    safeLogoUrls,
} from './tray-notification';
import {
    normalizeTrayState,
    trayActionFromUrl,
    trayMenuHtml,
    trayMenuPosition,
} from './tray-menu';

describe('tray residence (STRICT)', () => {
    it('STRICT: a login launch starts hidden beside the clock', () => {
        expect(shouldStartHidden(['9PLAY.exe', HIDDEN_LAUNCH_ARG])).toBe(
            true
        );
        expect(shouldStartHidden(['9PLAY.exe'])).toBe(false);
    });

    it('STRICT: closing hides to the tray; only quitting closes', () => {
        expect(shouldHideOnClose(false)).toBe(true);
        expect(shouldHideOnClose(true)).toBe(false);
    });

    it('STRICT: open-at-login registers a hidden launch, off removes it', () => {
        const platform = Object.getOwnPropertyDescriptor(process, 'platform');
        Object.defineProperty(process, 'platform', { value: 'win32' });
        try {
            applyOpenAtLogin(true);
        expect(app.setLoginItemSettings).toHaveBeenCalledWith({
            openAtLogin: true,
            args: [HIDDEN_LAUNCH_ARG],
        });
            applyOpenAtLogin(false);
            expect(app.setLoginItemSettings).toHaveBeenCalledWith({
                openAtLogin: false,
                args: [],
            });
        } finally {
            if (platform) Object.defineProperty(process, 'platform', platform);
        }
    });

    it('STRICT: notification carries both logos, escaped, http(s) only', () => {
        const payload = normalizePayload({
            title: 'الأهلي <b>×</b> الزمالك',
            body: 'تبدأ بعد 10 دقائق · ON Sport',
            logos: [
                'https://example.com/ahly.png',
                'javascript:alert(1)',
                'https://example.com/zamalek.png',
                'https://example.com/extra.png',
            ],
            leagueLogo: 'https://example.com/egy-cup.png',
            watch: { link: ['/workspace/live'], state: { id: 1 } },
        });
        expect(payload.logos).toEqual([
            'https://example.com/ahly.png',
            'https://example.com/zamalek.png',
        ]);
        expect(payload.watch?.link).toEqual(['/workspace/live']);
        const html = notificationHtml(payload);
        expect(html).toContain('https://example.com/ahly.png');
        expect(html).toContain('https://example.com/egy-cup.png');
        expect(html).toContain('&lt;b&gt;');
        expect(html).not.toContain('<b>×</b>');
        expect(safeLogoUrls('nope')).toEqual([]);
    });
    it('STRICT: navy tray menu carries every agreed item', () => {
        const html = trayMenuHtml(
            {
                nextMatch: {
                    title: 'الأهلي × الزمالك',
                    timeLabel: '٩:٠٠ م · تبدأ بعد 10 دقيقة',
                    homeName: 'الأهلي',
                    awayName: 'الزمالك',
                    homeLogo: 'https://example.com/ahly.png',
                    awayLogo: 'https://example.com/zamalek.png',
                    leagueName: 'كأس مصر',
                    leagueLogo: 'https://example.com/egy-cup.png',
                },
                lastChannel: {
                    name: 'ON Sport',
                    watch: { link: ['/workspace/live'] },
                },
                notificationsEnabled: true,
            },
            false
        );
        for (const label of [
            'الأهلي',
            'الزمالك',
            'كأس مصر',
            'https://example.com/ahly.png',
            'https://example.com/zamalek.png',
            'https://example.com/egy-cup.png',
            'فتح المباريات',
            'آخر قناة شغالة',
            'ON Sport',
            'التنبيهات',
            'التشغيل مع الويندوز',
            'الإعدادات',
            'فتح 9PLAY',
            'خروج',
        ]) {
            expect(html).toContain(label);
        }
        expect(html).toContain('#12283d');
        expect(html).toContain('9play-tray://action/matches');
        expect(html).toContain('9play-tray://action/quit');
    });

    it('STRICT: tray state from renderer is normalized, actions allowlisted', () => {
        const state = normalizeTrayState({
            nextMatch: {
                title: '  A × B  ',
                timeLabel: 'x',
                homeLogo: 'javascript:alert(1)',
                leagueLogo: 'https://example.com/cup.png',
            },
            lastChannel: {
                name: 'Ch',
                watch: { link: ['https://evil.example', '/workspace/live'] },
            },
            notificationsEnabled: false,
        });
        expect(state.nextMatch?.title).toBe('A × B');
        expect(state.nextMatch?.homeLogo).toBe('');
        expect(state.nextMatch?.leagueLogo).toBe(
            'https://example.com/cup.png'
        );
        expect(state.lastChannel?.watch.link).toEqual(['/workspace/live']);
        expect(state.notificationsEnabled).toBe(false);
        expect(normalizeTrayState(null).notificationsEnabled).toBe(true);
        expect(trayActionFromUrl('9play-tray://action/settings')).toBe(
            'settings'
        );
        expect(trayActionFromUrl('9play-tray://action/rm-rf')).toBeNull();
        expect(trayActionFromUrl('https://example.com')).toBeNull();
    });

    it('STRICT: menu anchors above the tray icon inside the work area', () => {
        const pos = trayMenuPosition(
            { x: 1800, y: 1040, width: 24, height: 24 },
            { x: 0, y: 0, width: 1920, height: 1040 }
        );
        expect(pos.x).toBeLessThanOrEqual(1920 - 300);
        expect(pos.y + 430).toBeLessThanOrEqual(1040);
    });
});
