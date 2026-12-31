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
 * are read here. Item clicks report through a console message (see
 * TRAY_ACTION_CONSOLE_PREFIX): a custom-protocol link from this data:
 * page is blocked by Chromium before will-navigate ever fires, which
 * left every button dead and a blank navy window (2026-12-31).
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
        broadcasterName: string;
        broadcasterLogo: string;
    } | null;
    lastChannel: {
        name: string;
        logo: string;
        watch: TrayWatchTarget;
    } | null;
    notificationsEnabled: boolean;
}

export type TrayMenuAction =
    | 'open'
    | 'matches'
    | 'live'
    | 'favorites'
    | 'settings'
    | 'last-channel'
    | 'toggle-notifications'
    | 'toggle-open-at-login'
    | 'quit';

const ACTIONS: readonly TrayMenuAction[] = [
    'open',
    'matches',
    'live',
    'favorites',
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

/** Bundled broadcaster logos only: a file:// URL into the app assets. */
export function safeBundledLogoUrl(value: unknown): string {
    return typeof value === 'string' &&
        /^file:\/\/\/[^"'<>\s]*\/assets\/channel-logos\/[a-z0-9-]+\.svg$/i.test(
            value
        )
        ? value
        : safeLogoUrl(value);
}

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
                  broadcasterName: cleanText(next?.['broadcasterName'], 60),
                  broadcasterLogo: safeBundledLogoUrl(
                      next?.['broadcasterLogo']
                  ),
              }
            : null,
        lastChannel:
            lastName && lastWatch
                ? {
                      name: lastName,
                      logo: safeLogoUrl(last?.['logo']),
                      watch: lastWatch,
                  }
                : null,
        notificationsEnabled: p['notificationsEnabled'] !== false,
    };
}

export const TRAY_ACTION_CONSOLE_PREFIX = '9PLAY_TRAY_ACTION:';

/** Only an allowlisted action id in the exact console shape counts. */
export function trayActionFromConsoleMessage(
    message: unknown
): TrayMenuAction | null {
    if (typeof message !== 'string') return null;
    if (!message.startsWith(TRAY_ACTION_CONSOLE_PREFIX)) return null;
    const action = message.slice(
        TRAY_ACTION_CONSOLE_PREFIX.length
    ) as TrayMenuAction;
    return ACTIONS.includes(action) ? action : null;
}

function toggle(
    action: TrayMenuAction,
    icon: string,
    label: string,
    checked: boolean
): string {
    return `<a class="row" href="#" data-action="${action}"><span class="row-icon">${icon}</span><span class="label">${escapeHtml(
        label
    )}</span><span class="switch ${checked ? 'on' : ''}"><span class="knob"></span></span></a>`;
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
    const team = (name: string, logo: string) =>
        `<div class="team">${logoImg(logo, 'team-logo')}<div class="team-name">${escapeHtml(name)}</div></div>`;
    const next = m
        ? `<div class="next">
<div class="next-league">${logoImg(m.leagueLogo, 'league-logo')}<span>${escapeHtml(m.leagueName || 'المباراة الجاية')}</span></div>
<div class="next-teams">${team(m.homeName || m.title, m.homeLogo)}<div class="vs">×</div>${m.awayName ? team(m.awayName, m.awayLogo) : ''}</div>
<div class="next-meta"><span class="next-time">${escapeHtml(m.timeLabel)}</span>${
              m.broadcasterName || m.broadcasterLogo
                  ? `<span class="broadcaster">${logoImg(m.broadcasterLogo, 'broadcaster-logo')}<span>${escapeHtml(m.broadcasterName)}</span></span>`
                  : ''
          }</div></div>`
        : `<div class="next empty"><div class="next-title">⚽ لا مباراة قادمة</div></div>`;
    const last = state.lastChannel;
    const lastRow = last
        ? `<a class="row last" href="#" data-action="last-channel">${last.logo ? logoImg(last.logo, 'channel-logo') : '<span class="row-icon">📺</span>'}<span class="last-text"><span class="last-caption">آخر قناة شغالة</span><span class="last-name">${escapeHtml(last.name)}</span></span><span class="play">▶</span></a>`
        : `<div class="row disabled"><span class="row-icon">📺</span><span class="last-text"><span class="last-caption">آخر قناة شغالة</span><span class="last-name">لا قناة بعد</span></span></div>`;
    return `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
<style>
*{box-sizing:border-box;margin:0;font-family:"Segoe UI",Tahoma,sans-serif}
body{background:linear-gradient(160deg,#16324e,#0d1f31 70%);color:#fff;
border:1px solid #35608c;border-radius:16px;height:100vh;padding:12px;
overflow:hidden;user-select:none}
.brand{display:flex;align-items:center;gap:8px;padding:2px 4px 10px}
.brand-mark{font-size:19px;font-weight:900;letter-spacing:.5px}
.brand-mark b{color:#00aff5}
.brand-sub{font-size:10px;color:#9db9d4;letter-spacing:2px}
.brand-dot{margin-inline-start:auto;width:8px;height:8px;border-radius:50%;
background:#35d07f;box-shadow:0 0 8px #35d07f}
.next{background:linear-gradient(150deg,#1d425f,#10283f);border:1px solid #35608c;
border-radius:13px;padding:11px 12px;margin-bottom:10px;
box-shadow:0 6px 18px rgba(0,0,0,.35)}
.next.empty{padding:16px 12px;text-align:center}
.next-title{font-size:14px;font-weight:700;color:#cfe2f2}
.next-league{display:flex;align-items:center;justify-content:center;gap:7px;
font-size:12px;font-weight:700;color:#ffd34d;margin-bottom:9px}
.league-logo{width:20px;height:20px;object-fit:contain;flex:none}
.next-teams{display:flex;align-items:flex-start;justify-content:space-around;gap:6px}
.team{flex:1;min-width:0;text-align:center}
.team-logo{width:42px;height:42px;object-fit:contain}
.team-name{font-size:13.5px;font-weight:800;margin-top:5px;white-space:nowrap;
overflow:hidden;text-overflow:ellipsis}
.vs{color:#f5c518;font-size:17px;font-weight:900;padding-top:12px;flex:none}
.next-meta{display:flex;align-items:center;justify-content:center;gap:10px;
margin-top:10px;flex-wrap:wrap}
.next-time{font-size:12.5px;font-weight:800;color:#ffd34d;
background:rgba(245,197,24,.13);border:1px solid rgba(245,197,24,.45);
border-radius:999px;padding:3px 11px}
.broadcaster{display:inline-flex;align-items:center;gap:6px;font-size:12px;
font-weight:700;color:#eaf2fa;background:rgba(255,255,255,.08);
border:1px solid #35608c;border-radius:999px;padding:3px 11px}
.broadcaster-logo{height:15px;max-width:52px;object-fit:contain}
.quick{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:10px}
.tile{display:flex;flex-direction:column;align-items:center;gap:5px;padding:11px 4px;
border-radius:12px;background:rgba(255,255,255,.06);border:1px solid #2b4a68;
color:#eaf2fa;text-decoration:none;font-size:12.5px;font-weight:800;cursor:pointer}
.tile:hover{background:#1d425f;border-color:#f5c518}
.tile-icon{font-size:19px;line-height:1}
.row{display:flex;align-items:center;gap:10px;padding:9px 11px;border-radius:11px;
color:#eaf2fa;text-decoration:none;font-size:13.5px;font-weight:700;cursor:pointer}
.row:hover{background:rgba(255,255,255,.08)}
.row.disabled{opacity:.45;cursor:default}
.row.disabled:hover{background:transparent}
.row-icon{flex:none;width:26px;text-align:center;font-size:16px}
.label{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.channel-logo{flex:none;width:34px;height:26px;object-fit:contain;
background:rgba(255,255,255,.92);border-radius:6px;padding:2px}
.last-text{flex:1;min-width:0;display:flex;flex-direction:column}
.last-caption{font-size:10.5px;color:#9db9d4;font-weight:700}
.last-name{font-size:13.5px;font-weight:800;white-space:nowrap;overflow:hidden;
text-overflow:ellipsis}
.play{flex:none;width:26px;height:26px;border-radius:50%;background:#f5c518;
color:#12283d;display:flex;align-items:center;justify-content:center;
font-size:11px;font-weight:900}
.switch{flex:none;width:38px;height:21px;border-radius:999px;background:#33506e;
position:relative;transition:background .15s}
.switch.on{background:#f5c518}
.knob{position:absolute;top:2.5px;inset-inline-start:3px;width:16px;height:16px;
border-radius:50%;background:#dbe9f5;transition:transform .15s}
.switch.on .knob{transform:translateX(-16px);background:#12283d}
.sep{height:1px;background:#2b4a68;margin:8px 4px}
.footer{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px}
.foot{display:flex;align-items:center;justify-content:center;gap:6px;padding:10px 4px;
border-radius:11px;background:rgba(255,255,255,.06);border:1px solid #2b4a68;
color:#eaf2fa;text-decoration:none;font-size:12.5px;font-weight:800;cursor:pointer}
.foot:hover{background:#1d425f;border-color:#f5c518}
.foot.quit{color:#ffb4a2}
.foot.quit:hover{border-color:#ff8a70;background:rgba(255,110,80,.12)}
</style></head><body>
<div class="brand"><span class="brand-mark"><b>9</b>PLAY</span><span class="brand-sub">IPTV PLAYER</span><span class="brand-dot"></span></div>
${next}
<div class="quick">
<a class="tile" href="#" data-action="matches"><span class="tile-icon">⚽</span>المباريات</a>
<a class="tile" href="#" data-action="live"><span class="tile-icon">📺</span>البث المباشر</a>
<a class="tile" href="#" data-action="favorites"><span class="tile-icon">⭐</span>المفضلة</a>
</div>
${lastRow}
<div class="sep"></div>
${toggle('toggle-notifications', '🔔', 'التنبيهات', state.notificationsEnabled)}
${toggle('toggle-open-at-login', '🪟', 'التشغيل مع الويندوز', openAtLogin)}
<div class="sep"></div>
<div class="footer">
<a class="foot" href="#" data-action="settings">⚙ الإعدادات</a>
<a class="foot" href="#" data-action="open">فتح 9PLAY</a>
<a class="foot quit" href="#" data-action="quit">خروج</a>
</div>
<script>
document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-action]');
    if (!el) return;
    e.preventDefault();
    console.log('${TRAY_ACTION_CONSOLE_PREFIX}' + el.dataset.action);
});
</script>
</body></html>`;
}

export const TRAY_MENU_WIDTH = 340;
export const TRAY_MENU_HEIGHT = 560;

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

/** Visual-test hook: click a real menu button in the real window. */
export async function clickTrayMenuButtonForTest(
    action: TrayMenuAction
): Promise<boolean> {
    if (!isTrayMenuOpen()) return false;
    return menuWindow!.webContents.executeJavaScript(
        `(() => { const el = document.querySelector('[data-action="${action}"]'); if (!el) return false; el.click(); return true; })()`
    );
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
            win.setBounds({
                x: pos.x,
                y: pos.y,
                width: TRAY_MENU_WIDTH,
                height: TRAY_MENU_HEIGHT,
            });
            win.show();
            win.focus();
        });
        win.on('blur', () => closeTrayMenu());
        win.on('closed', () => {
            if (menuWindow === win) menuWindow = null;
        });
        // Buttons report by console message; navigation never happens,
        // so no click can strand a blank navy window (2026-12-31).
        win.webContents.on('console-message', (event, _level, message) => {
            const text =
                typeof message === 'string'
                    ? message
                    : (event as { message?: unknown }).message;
            const action = trayActionFromConsoleMessage(text);
            if (!action) return;
            closeTrayMenu();
            onAction(action);
        });
        win.webContents.on('will-navigate', (event) => {
            event.preventDefault();
        });
        win.webContents.on('did-fail-load', () => closeTrayMenu());
        return true;
    } catch {
        menuWindow = null;
        return false;
    }
}

/**
 * STRICT (2026-12-31, «زر الاعدادات مبيفتحش»): a tray action picked
 * before the renderer subscribed (hidden login launch, menu opened
 * first) was sent into the void and lost. Navigation actions are now
 * held until the renderer proves it is listening by pushing tray
 * state, then flushed exactly once. Toggle actions are not held:
 * replaying a stale toggle would flip the wrong way.
 */
const NAV_ACTIONS: readonly TrayMenuAction[] = [
    'matches',
    'live',
    'favorites',
    'settings',
    'last-channel',
];
let rendererReady = false;
let pendingNavAction: TrayMenuAction | null = null;
let actionSender: ((action: TrayMenuAction) => void) | null = null;

export function registerTrayActionSender(
    sender: (action: TrayMenuAction) => void
): void {
    actionSender = sender;
}

/** Returns true when the action was delivered now, false when held. */
export function dispatchTrayAction(action: TrayMenuAction): boolean {
    if (rendererReady) {
        actionSender?.(action);
        return true;
    }
    if (NAV_ACTIONS.includes(action)) pendingNavAction = action;
    return false;
}

/** Renderer pushed state = its action listener is live; flush held nav. */
export function markTrayRendererReady(): void {
    rendererReady = true;
    const pending = pendingNavAction;
    pendingNavAction = null;
    if (pending) actionSender?.(pending);
}

/** Test hook: forget readiness between cases. */
export function resetTrayDispatchForTest(): void {
    rendererReady = false;
    pendingNavAction = null;
    actionSender = null;
}
