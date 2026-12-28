import type { IpcMain } from 'electron';
import { handleBridgeInvoke } from './bridge-invoke-handler';

/**
 * Matches source fetch in the main process. The renderer runs from
 * file:// (null origin), so its own fetch to the matches sources is
 * CORS-blocked even with a permissive CSP — that is why v0.26.55
 * showed «لا مباريات» / «تعذّر تحديث المباريات». This handler fetches
 * text for an allowlist of hosts only, with redirect re-validation, a
 * size ceiling and a timeout; it never forwards credentials or cookies.
 */
export const MATCH_SOURCE_HOSTS = new Set([
    'yallakora.com',
    'www.yallakora.com',
    'site.api.espn.com',
    'webws.365scores.com',
    'kooora.com',
    'www.kooora.com',
]);

const MAX_BYTES = 4_000_000;
const TIMEOUT_MS = 12_000;
const MAX_REDIRECTS = 3;
const USER_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function validateMatchSourceUrl(value: unknown): URL {
    if (typeof value !== 'string' || value.length > 2048) {
        throw new Error('Invalid matches source URL');
    }
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        throw new Error('Invalid matches source URL');
    }
    if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        !MATCH_SOURCE_HOSTS.has(url.hostname.toLowerCase())
    ) {
        throw new Error('Matches source host is not allowlisted');
    }
    return url;
}

type FetchLike = (
    url: string,
    init: {
        headers: Record<string, string>;
        redirect: 'manual';
        signal: AbortSignal;
    }
) => Promise<Response>;

export async function fetchMatchSourceText(
    value: unknown,
    fetchFn: FetchLike = fetch as FetchLike
): Promise<string> {
    let url = validateMatchSourceUrl(value);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const response = await fetchFn(url.toString(), {
            headers: {
                Accept: 'text/html,application/json;q=0.9,*/*;q=0.5',
                'Accept-Language': 'ar,en;q=0.8',
                'User-Agent': USER_AGENT,
            },
            redirect: 'manual',
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (response.status >= 300 && response.status < 400) {
            const location = response.headers.get('location');
            if (!location || hop === MAX_REDIRECTS) {
                throw new Error('Matches source redirect refused');
            }
            url = validateMatchSourceUrl(new URL(location, url).toString());
            continue;
        }
        if (!response.ok) {
            throw new Error(`Matches source HTTP ${response.status}`);
        }
        const declared = Number(response.headers.get('content-length'));
        if (Number.isFinite(declared) && declared > MAX_BYTES) {
            throw new Error('Matches source response too large');
        }
        const text = await response.text();
        if (text.length > MAX_BYTES) {
            throw new Error('Matches source response too large');
        }
        return text;
    }
    throw new Error('Matches source redirect refused');
}

export function registerMatchesSourceEvents(
    ipc: Pick<IpcMain, 'handle'>
): void {
    handleBridgeInvoke(ipc, 'fetchMatchSourceText', (_event, url) =>
        fetchMatchSourceText(url)
    );
}
