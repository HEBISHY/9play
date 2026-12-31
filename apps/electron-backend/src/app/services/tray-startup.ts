/**
 * Tray residence + start-with-Windows (agreed 2026-12-31): the app opens
 * with Windows and sits beside the clock; the window does not show until
 * the user opens it. Clicking the tray icon opens the window, closing the
 * window returns it beside the clock, and quitting for real happens only
 * from the tray menu. Match reminders therefore reach the user even when
 * the window was never opened.
 */
import { app, Menu, nativeImage, Tray } from 'electron';
import { existsSync } from 'fs';
import { join, resolve } from 'path';
import { rendererAppName } from '../constants';
import { OPEN_AT_LOGIN, store } from './store.service';
import {
    closeTrayMenu,
    isTrayMenuOpen,
    showTrayMenu,
    type TrayMenuAction,
} from './tray-menu';

export const HIDDEN_LAUNCH_ARG = '--hidden';

/** Login launches carry --hidden: load everything, show nothing. */
export function shouldStartHidden(argv: readonly string[]): boolean {
    return argv.includes(HIDDEN_LAUNCH_ARG);
}

/** Closing hides to the tray; only a real quit closes. */
export function shouldHideOnClose(quitting: boolean): boolean {
    return !quitting;
}

export function isOpenAtLoginEnabled(): boolean {
    return store.get(OPEN_AT_LOGIN, true) !== false;
}

/**
 * Registers/unregisters the login item. Packaged builds only: in dev the
 * executable is Electron itself and registering it would hijack logins.
 * The login launch is hidden in the tray, never a window in the face.
 */
export function applyOpenAtLogin(enabled: boolean): void {
    store.set(OPEN_AT_LOGIN, enabled);
    if (!app.isPackaged) return;
    if (process.platform !== 'win32' && process.platform !== 'darwin') {
        return;
    }
    app.setLoginItemSettings({
        openAtLogin: enabled,
        args: enabled ? [HIDDEN_LAUNCH_ARG] : [],
    });
}

let tray: Tray | null = null;

function trayIconPath(): string | null {
    const candidates = [
        resolve(
            __dirname,
            '..',
            rendererAppName,
            'assets',
            'icons',
            'icon.png'
        ),
        join(process.resourcesPath ?? '', 'icon.png'),
    ];
    return candidates.find((p) => existsSync(p)) ?? null;
}

export interface TrayHandlers {
    showWindow(): void;
    quit(): void;
    /** Menu actions the renderer owns (navigate, toggles it persists). */
    onMenuAction(action: TrayMenuAction): void;
}

/** Creates the tray icon once; returns false when no icon is available. */
export function installTray(handlers: TrayHandlers): boolean {
    if (tray) return true;
    const iconPath = trayIconPath();
    if (!iconPath) return false;
    const image = nativeImage.createFromPath(iconPath);
    if (image.isEmpty()) return false;
    tray = new Tray(image.resize({ width: 16, height: 16 }));
    tray.setToolTip('9PLAY');
    const handleAction = (action: TrayMenuAction) => {
        if (action === 'quit') return handlers.quit();
        if (action === 'open') return handlers.showWindow();
        if (action === 'toggle-open-at-login') {
            applyOpenAtLogin(!isOpenAtLoginEnabled());
            return;
        }
        handlers.onMenuAction(action);
    };
    // Right-click: the full navy menu (agreed 2026-12-31). The native
    // menu is only a fallback when the navy window cannot show.
    tray.on('right-click', () => {
        if (isTrayMenuOpen()) return closeTrayMenu();
        const shown = showTrayMenu(
            tray!.getBounds(),
            isOpenAtLoginEnabled(),
            handleAction
        );
        if (!shown) {
            tray!.popUpContextMenu(
                Menu.buildFromTemplate([
                    {
                        label: 'فتح 9PLAY',
                        click: () => handlers.showWindow(),
                    },
                    { type: 'separator' },
                    { label: 'خروج', click: () => handlers.quit() },
                ])
            );
        }
    });
    tray.on('click', () => handlers.showWindow());
    tray.on('double-click', () => handlers.showWindow());
    return true;
}
