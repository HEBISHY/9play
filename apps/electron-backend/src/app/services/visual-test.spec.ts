jest.mock('electron', () => ({
    desktopCapturer: { getSources: jest.fn() },
    screen: { getPrimaryDisplay: jest.fn() },
}));
jest.mock('./tray-menu', () => ({
    clickTrayMenuButtonForTest: jest.fn(),
    closeTrayMenu: jest.fn(),
    isTrayMenuOpen: jest.fn(),
    setTrayMenuState: jest.fn(),
    showTrayMenu: jest.fn(),
}));
jest.mock('./tray-notification', () => ({
    showTrayNotification: jest.fn(),
}));

import { VISUAL_TEST_SECTIONS, visualTestDir } from './visual-test';

describe('visual test mode (STRICT)', () => {
    it('STRICT: off unless the env dir is set — normal launches never enter', () => {
        expect(visualTestDir({})).toBeNull();
        expect(visualTestDir({ NINEPLAY_VISUAL_TEST_DIR: '  ' })).toBeNull();
        expect(
            visualTestDir({ NINEPLAY_VISUAL_TEST_DIR: 'C:\\shots' })
        ).toBe('C:\\shots');
    });

    it('STRICT: every section is photographed, names unique', () => {
        const names = VISUAL_TEST_SECTIONS.map((s) => s.name);
        expect(new Set(names).size).toBe(names.length);
        for (const required of [
            'home',
            'matches',
            'live-tv',
            'favorites',
            'search',
            'sources',
            'settings',
        ]) {
            expect(names).toContain(required);
        }
        for (const s of VISUAL_TEST_SECTIONS) {
            expect(s.hash.startsWith('#/workspace/')).toBe(true);
        }
    });
});
