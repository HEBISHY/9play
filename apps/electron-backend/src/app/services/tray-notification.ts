/**
 * Small navy match notification beside the clock (style #1 agreed
 * 2026-12-31): a frameless always-on-top window at the bottom-right of
 * the work area, both team logos, one line of text, a Watch button.
 * Clicking it opens the app window on the stored HD channel; it closes
 * itself after a few seconds. Native OS toasts cannot carry this style
 * or both logos, so this is a real (tiny) window, not a toast.
 */
import { BrowserWindow, screen } from 'electron';

export interface TrayNotificationPayload {
    title: string;
    body: string;
    logos: string[];
    leagueLogo?: string;
    watch?: { link: string[]; state?: unknown };
}

const WIDTH = 396;
const HEIGHT = 104;
const MARGIN = 12;
const AUTO_CLOSE_MS = 15_000;

export function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

/** Only http(s) logo URLs may render; anything else is dropped. */
export function safeLogoUrl(logo: unknown): string {
    return typeof logo === 'string' && /^https?:\/\//i.test(logo)
        ? logo
        : '';
}

export function safeLogoUrls(logos: unknown): string[] {
    if (!Array.isArray(logos)) return [];
    return logos.map(safeLogoUrl).filter(Boolean).slice(0, 2);
}

export function normalizePayload(raw: unknown): TrayNotificationPayload {
    const p = (raw ?? {}) as Record<string, unknown>;
    const watch = p['watch'] as
        | { link?: unknown; state?: unknown }
        | undefined;
    return {
        title: String(p['title'] ?? '').slice(0, 120) || '9PLAY',
        body: String(p['body'] ?? '').slice(0, 300),
        logos: safeLogoUrls(p['logos']),
        leagueLogo: safeLogoUrl(p['leagueLogo']) || undefined,
        watch:
            watch && Array.isArray(watch.link)
                ? {
                      link: watch.link.filter(
                          (s): s is string => typeof s === 'string'
                      ),
                      state: watch.state,
                  }
                : undefined,
    };
}

export function notificationHtml(payload: TrayNotificationPayload): string {
    const league = payload.leagueLogo
        ? `<img class="league" src="${escapeHtml(payload.leagueLogo)}" alt="" onerror="this.remove()">`
        : '';
    const logos = payload.logos
        .map(
            (u) =>
                `<img src="${escapeHtml(u)}" alt="" onerror="this.remove()">`
        )
        .join('<span class="x">×</span>');
    return `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
<style>
*{box-sizing:border-box;margin:0;font-family:"Segoe UI",Tahoma,sans-serif}
body{background:#12283d;color:#fff;border:1px solid #2b4a68;border-radius:12px;
height:100vh;display:flex;align-items:center;gap:12px;padding:12px 14px;cursor:pointer;overflow:hidden}
.logos{display:flex;align-items:center;gap:6px;flex:none}
.logos img{width:34px;height:34px;object-fit:contain}
.league{width:20px;height:20px;object-fit:contain;flex:none}
.x{color:#f5c518;font-weight:700}
.text{flex:1;min-width:0}
.title{font-size:15px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.body{font-size:12.5px;color:#bcd3e8;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
button{flex:none;background:#f5c518;color:#12283d;border:0;border-radius:999px;
padding:7px 16px;font-size:13px;font-weight:700;cursor:pointer}
</style></head><body>
<div class="logos">${logos}</div>
${league}<div class="text"><div class="title">${escapeHtml(payload.title)}</div>
<div class="body">${escapeHtml(payload.body)}</div></div>
<button>شاهد HD</button>
</body></html>`;
}

let current: BrowserWindow | null = null;

/**
 * Shows the notification; `onClick` runs when the user clicks it.
 * Returns false when it could not be shown (caller falls back to the
 * native OS notification).
 */
export function showTrayNotification(
    payload: TrayNotificationPayload,
    onClick: () => void
): boolean {
    try {
        current?.close();
        const { workArea } = screen.getPrimaryDisplay();
        const win = new BrowserWindow({
            width: WIDTH,
            height: HEIGHT,
            x: workArea.x + workArea.width - WIDTH - MARGIN,
            y: workArea.y + workArea.height - HEIGHT - MARGIN,
            frame: false,
            transparent: false,
            backgroundColor: '#12283d',
            alwaysOnTop: true,
            skipTaskbar: true,
            resizable: false,
            focusable: false,
            show: false,
            webPreferences: { nodeIntegration: false, contextIsolation: true },
        });
        current = win;
        void win.loadURL(
            'data:text/html;charset=utf-8,' +
                encodeURIComponent(notificationHtml(payload))
        );
        win.once('ready-to-show', () => win.showInactive());
        const timer = setTimeout(() => {
            if (!win.isDestroyed()) win.close();
        }, AUTO_CLOSE_MS);
        win.on('closed', () => {
            clearTimeout(timer);
            if (current === win) current = null;
        });
        // Any click on the card (button included) opens the channel.
        win.webContents.on('before-input-event', (_e, input) => {
            if (input.type === 'mouseDown') {
                onClick();
                if (!win.isDestroyed()) win.close();
            }
        });
        return true;
    } catch {
        return false;
    }
}
