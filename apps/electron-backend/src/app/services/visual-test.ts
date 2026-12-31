/**
 * Visual test mode (agreed 2026-12-31): before a release, GitHub Actions
 * runs the packaged app on windows-latest and photographs it, so UI,
 * tray menu and notification card are seen before they reach the user.
 * Enabled only by NINEPLAY_VISUAL_TEST_DIR; normal launches never enter
 * here. Screenshots are full-screen, lossless PNG at the display's
 * native resolution — never compressed, never cropped. The same shots
 * (every section, synthetic/no subscription data) are the source set
 * for the project README screenshots.
 */
import { desktopCapturer, screen, type BrowserWindow } from 'electron';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { closeTrayMenu, showTrayMenu } from './tray-menu';
import { showTrayNotification } from './tray-notification';

export function visualTestDir(
    env: NodeJS.ProcessEnv = process.env
): string | null {
    const dir = env['NINEPLAY_VISUAL_TEST_DIR']?.trim();
    return dir ? dir : null;
}

/** Every section, photographed in order. Hash routes, no subscription. */
export const VISUAL_TEST_SECTIONS: ReadonlyArray<{
    name: string;
    hash: string;
}> = [
    { name: 'home', hash: '#/workspace/dashboard' },
    { name: 'matches', hash: '#/workspace/matches' },
    { name: 'live-tv', hash: '#/workspace/explore' },
    { name: 'favorites', hash: '#/workspace/global-favorites' },
    { name: 'recent', hash: '#/workspace/global-recent' },
    { name: 'search', hash: '#/workspace/search' },
    { name: 'sources', hash: '#/workspace/sources' },
    { name: 'settings', hash: '#/workspace/settings' },
];

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function captureScreenPng(path: string): Promise<number> {
    const display = screen.getPrimaryDisplay();
    const scale = display.scaleFactor || 1;
    const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: {
            width: Math.round(display.size.width * scale),
            height: Math.round(display.size.height * scale),
        },
    });
    const shot = sources[0]?.thumbnail;
    if (!shot || shot.isEmpty()) throw new Error('empty screen capture');
    const png = shot.toPNG();
    writeFileSync(path, png);
    return png.length;
}

export interface VisualTestHooks {
    showWindow(): void;
    mainWindow(): BrowserWindow | null;
    quit(): void;
}

export async function runVisualTest(
    dir: string,
    hooks: VisualTestHooks
): Promise<void> {
    mkdirSync(dir, { recursive: true });
    const shots: Array<{ file: string; bytes: number }> = [];
    const shoot = async (file: string) => {
        shots.push({ file, bytes: await captureScreenPng(join(dir, file)) });
    };
    try {
        hooks.showWindow();
        await delay(8000);
        const win = hooks.mainWindow();
        win?.maximize();
        win?.focus();
        await delay(2000);
        for (const section of VISUAL_TEST_SECTIONS) {
            await win?.webContents
                .executeJavaScript(
                    `location.hash = ${JSON.stringify(section.hash)}`
                )
                .catch(() => undefined);
            await delay(3500);
            await shoot(`section-${section.name}.png`);
        }
        // Tray menu beside the clock (bottom-right of the work area).
        const { workArea } = screen.getPrimaryDisplay();
        showTrayMenu(
            {
                x: workArea.x + workArea.width - 40,
                y: workArea.y + workArea.height - 10,
                width: 24,
                height: 10,
            },
            true,
            () => undefined
        );
        await delay(1800);
        await shoot('tray-menu.png');
        closeTrayMenu();
        // Notification card, synthetic teams only.
        showTrayNotification(
            {
                title: 'الأهلي × الزمالك',
                body: 'تبدأ بعد 10 دقائق · ON Sport',
                logos: [],
            },
            () => undefined
        );
        await delay(1800);
        await shoot('notification-card.png');
        const display = screen.getPrimaryDisplay();
        writeFileSync(
            join(dir, 'report.json'),
            JSON.stringify(
                {
                    ok: true,
                    display: display.size,
                    scaleFactor: display.scaleFactor,
                    shots,
                },
                null,
                2
            )
        );
    } catch (error) {
        writeFileSync(
            join(dir, 'report.json'),
            JSON.stringify(
                { ok: false, error: String(error), shots },
                null,
                2
            )
        );
        throw error;
    } finally {
        hooks.quit();
    }
}
