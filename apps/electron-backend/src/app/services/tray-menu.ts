/**
 * Full navy tray menu beside the clock (agreed 2026-12-31: «كلهم +
 * اعدادات»). The native Windows tray menu cannot carry the app identity
 * (white default, two items), so — like the match notification card —
 * this is a small frameless navy window anchored above the tray icon:
 * next match + its time, matches, last played channel, notifications
 * on/off, start-with-Windows on/off, settings, open, quit.
 *
 * Renderer-owned facts (next match, last channel, notifications flag)
 * arrive over IPC as TrayMenuState; main-owned facts (open-at-login)
 * are read here. Item clicks navigate to `9play-tray://action/<id>`,
 * intercepted before any real navigation happens.
 */
import { BrowserWindow, screen } from 'electron';
import { escapeHtml, safeLogoUrl } from './tray-notification';

export interface TrayWatchTarget {
    link: string[];
    state?: unknown;
}

export interface TrayMenuState {
    nextMatch: {
        title: string;
        timeLabel: string;
        homeName: string;
        awayName: string;
        homeLogo: string;
        awayLogo: string;
        leagueName: string;
        leagueLogo: string;
    } | null;
    lastChannel: { name: string; watch: TrayWatchTarget } | null;
    notificationsEnabled: boolean;
}

export type TrayMenuAction =
    | 'open'
    | 'matches'
    | 'settings'
    | 'last-channel'
    | 'toggle-notifications'
    | 'toggle-open-at-login'
    | 'quit';

const ACTIONS: readonly TrayMenuAction[] = [
    'open',
    'matches',
    'settings',
    'last-channel',
    'toggle-notifications',
    'toggle-open-at-login',
    'quit',
];

export const EMPTY_TRAY_STATE: TrayMenuState = {
    nextMatch: null,
    lastChannel: null,
    notificationsEnabled: true,
};

function cleanText(value: unknown, max: number): string {
    return typeof value === 'string' ? value.slice(0, max).trim() : '';
}

function cleanWatch(raw: unknown): TrayWatchTarget | null {
    const w = raw as { link?: unknown; state?: unknown } | null;
    if (!w || !Array.isArray(w.link)) return null;
    const link = w.link.filter(
        (s): s is string => typeof s === 'string' && s.startsWith('/')
    );
    return link.length ? { link, state: w.state } : null;
}

/** Renderer state is untrusted input: keep only the known shape. */
export function normalizeTrayState(raw: unknown): TrayMenuState {
    const p = (raw ?? {}) as Record<string, unknown>;
    const next = p['nextMatch'] as Record<string, unknown> | null;
    const last = p['lastChannel'] as Record<string, unknown> | null;
    const nextTitle = cleanText(next?.['title'], 120);
    const lastName = cleanText(last?.['name'], 120);
    const lastWatch = cleanWatch(last?.['watch']);
    return {
        nextMatch: nextTitle
            ? {
                  title: nextTitle,
                  timeLabel: cleanText(next?.['timeLabel'], 60),
                  homeName: cleanText(next?.['homeName'], 60),
                  awayName: cleanText(next?.['awayName'], 60),
                  homeLogo: safeLogoUrl(next?.['homeLogo']),
                  awayLogo: safeLogoUrl(next?.['awayLogo']),
                  leagueName: cleanText(next?.['leagueName'], 60),
                  leagueLogo: safeLogoUrl(next?.['leagueLogo']),
              }
            : null,
        lastChannel:
            lastName && lastWatch
                ? { name: lastName, watch: lastWatch }
                : null,
        notificationsEnabled: p['notificationsEnabled'] !== false,
    };
}

export function trayActionFromUrl(url: string): TrayMenuAction | null {
    const match = /^9play-tray:\/\/action\/([a-z-]+)$/.exec(url);
    const action = match?.[1] as TrayMenuAction | undefined;
    return action && ACTIONS.includes(action) ? action : null;
}

function item(
    action: TrayMenuAction,
    label: string,
    opts: { sub?: string; checked?: boolean; disabled?: boolean } = {}
): string {
    const check =
        opts.checked === undefined
            ? ''
            : `<span class="check ${opts.checked ? 'on' : ''}">${
                  opts.checked ? '✓' : ''
              }</span>`;
    const sub = opts.sub
        ? `<span class="sub">${escapeHtml(opts.sub)}</span>`
        : '';
    const cls = opts.disabled ? 'item disabled' : 'item';
    const href = opts.disabled ? '#' : `9play-tray://action/${action}`;
    return `<a class="${cls}" href="${href}">${check}<span class="label">${escapeHtml(
        label
    )}</span>${sub}</a>`;
}

export function trayMenuHtml(
    state: TrayMenuState,
    openAtLogin: boolean
): string {
    const logoImg = (url: string, cls: string) =>
        url
            ? `<img class="${cls}" src="${escapeHtml(url)}" alt="" onerror="this.remove()">`
            : '';
    const m = state.nextMatch;
    const next = m
        ? `<div class="next">${
              m.leagueName || m.leagueLogo
                  ? `<div class="next-league">${logoImg(m.leagueLogo, 'league-logo')}<span>${escapeHtml(m.leagueName)}</span></div>`
                  : ''
          }<div class="next-teams"><span class="team">${logoImg(m.homeLogo, 'team-logo')}<span>${escapeHtml(m.homeName || m.title)}</span></span>${
              m.awayName
                  ? `<span class="x">×</span><span class="team">${logoImg(m.awayLogo, 'team-logo')}<span>${escapeHtml(m.awayName)}</span></span>`
                  : ''
          }</div><div class="next-time">${escapeHtml(m.timeLabel)}</div></div>`
        : `<div class="next"><div class="next-title">⚽ لا مباراة قادمة</div></div>`;
    return `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
<style>
*{box-sizing:border-box;margin:0;font-family:"Segoe UI",Tahoma,sans-serif}
body{background:#12283d;color:#fff;border:1px solid #2b4a68;border-radius:14px;
height:100vh;padding:10px;overflow:hidden;user-select:none}
.next{background:#0d1f31;border:1px solid #2b4a68;border-radius:10px;
padding:10px 12px;margin-bottom:8px}
.next-title{font-size:14px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.next-time{font-size:12px;color:#f5c518;margin-top:5px}
.next-league{display:flex;align-items:center;gap:6px;font-size:12px;color:#9db9d4;margin-bottom:6px}
.league-logo{width:18px;height:18px;object-fit:contain;flex:none}
.next-teams{display:flex;align-items:center;gap:7px;font-size:14px;font-weight:700}
.team{display:flex;align-items:center;gap:6px;min-width:0}
.team span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.team-logo{width:24px;height:24px;object-fit:contain;flex:none}
.x{color:#f5c518;flex:none}
.item{display:flex;align-items:center;gap:8px;padding:9px 12px;border-radius:9px;
color:#eaf2fa;text-decoration:none;font-size:13.5px;cursor:pointer}
.item:hover{background:#1d3d5c}
.item.disabled{opacity:.45;cursor:default}
.item.disabled:hover{background:transparent}
.label{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sub{font-size:11.5px;color:#9db9d4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:45%}
.check{flex:none;width:18px;height:18px;border-radius:5px;border:1px solid #3d6184;
display:flex;align-items:center;justify-content:center;font-size:12px;color:#12283d}
.check.on{background:#f5c518;border-color:#f5c518;font-weight:800}
.sep{height:1px;background:#2b4a68;margin:7px 4px}
.quit{color:#ffb4a2}
</style></head><body>
${next}
${item('matches', 'فتح المباريات')}
${item('last-channel', 'آخر قناة شغالة', {
    sub: state.lastChannel?.name ?? 'لا قناة بعد',
    disabled: !state.lastChannel,
})}
<div class="sep"></div>
${item('toggle-notifications', 'التنبيهات', {
    checked: state.notificationsEnabled,
})}
${item('toggle-open-at-login', 'التشغيل مع الويندوز', {
    checked: openAtLogin,
})}
<div class="sep"></div>
${item('settings', 'الإعدادات')}
${item('open', 'فتح 9PLAY')}
<a class="item quit" href="9play-tray://action/quit"><span class="label">خروج</span></a>
</body></html>`;
}

export const TRAY_MENU_WIDTH = 300;
export const TRAY_MENU_HEIGHT = 430;

/** Anchored above the tray icon, clamped inside the work area. */
export function trayMenuPosition(
    trayBounds: { x: number; y: number; width: number; height: number },
    workArea: { x: number; y: number; width: number; height: number }
): { x: number; y: number } {
    const margin = 8;
    const x = Math.min(
        Math.max(
            trayBounds.x + trayBounds.width - TRAY_MENU_WIDTH,
            workArea.x + margin
        ),
        workArea.x + workArea.width - TRAY_MENU_WIDTH - margin
    );
    const above = trayBounds.y - TRAY_MENU_HEIGHT - margin;
    const y =
        above >= workArea.y + margin
            ? above
            : Math.min(
                  trayBounds.y + trayBounds.height + margin,
                  workArea.y + workArea.height - TRAY_MENU_HEIGHT - margin
              );
    return { x: Math.round(x), y: Math.round(y) };
}

let state: TrayMenuState = EMPTY_TRAY_STATE;
let menuWindow: BrowserWindow | null = null;

export function setTrayMenuState(next: TrayMenuState): void {
    state = next;
}

export function currentTrayState(): TrayMenuState {
    return state;
}

export function closeTrayMenu(): void {
    if (menuWindow && !menuWindow.isDestroyed()) menuWindow.close();
    menuWindow = null;
}

export function isTrayMenuOpen(): boolean {
    return !!menuWindow && !menuWindow.isDestroyed();
}

/**
 * Shows the navy menu above the tray icon. Returns false when it could
 * not be shown (caller falls back to the native menu).
 */
export function showTrayMenu(
    trayBounds: { x: number; y: number; width: number; height: number },
    openAtLogin: boolean,
    onAction: (action: TrayMenuAction) => void
): boolean {
    try {
        closeTrayMenu();
        const { workArea } = screen.getDisplayNearestPoint({
            x: trayBounds.x,
            y: trayBounds.y,
        });
        const pos = trayMenuPosition(trayBounds, workArea);
        const win = new BrowserWindow({
            width: TRAY_MENU_WIDTH,
            height: TRAY_MENU_HEIGHT,
            x: pos.x,
            y: pos.y,
            frame: false,
            transparent: false,
            backgroundColor: '#12283d',
            alwaysOnTop: true,
            skipTaskbar: true,
            resizable: false,
            movable: false,
            show: false,
            webPreferences: { nodeIntegration: false, contextIsolation: true },
        });
        menuWindow = win;
        void win.loadURL(
            'data:text/html;charset=utf-8,' +
                encodeURIComponent(trayMenuHtml(state, openAtLogin))
        );
        win.once('ready-to-show', () => {
            win.show();
            win.focus();
        });
        win.on('blur', () => closeTrayMenu());
        win.on('closed', () => {
            if (menuWindow === win) menuWindow = null;
        });
        win.webContents.on('will-navigate', (event, url) => {
            event.preventDefault();
            const action = trayActionFromUrl(url);
            closeTrayMenu();
            if (action) onAction(action);
        });
        return true;
    } catch {
        menuWindow = null;
        return false;
    }
}
