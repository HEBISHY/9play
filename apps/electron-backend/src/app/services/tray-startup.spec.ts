jest.mock('electron', () => ({
    app: { isPackaged: true, setLoginItemSettings: jest.fn() },
    Menu: { buildFromTemplate: jest.fn((t) => t) },
    nativeImage: { createFromPath: jest.fn() },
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
            watch: { link: ['/workspace/live'], state: { id: 1 } },
        });
        expect(payload.logos).toEqual([
            'https://example.com/ahly.png',
            'https://example.com/zamalek.png',
        ]);
        expect(payload.watch?.link).toEqual(['/workspace/live']);
        const html = notificationHtml(payload);
        expect(html).toContain('https://example.com/ahly.png');
        expect(html).toContain('&lt;b&gt;');
        expect(html).not.toContain('<b>×</b>');
        expect(safeLogoUrls('nope')).toEqual([]);
    });
});
