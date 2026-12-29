/**
 * 9PLAY subscription QR payload.
 *
 * Format: nineplay://xtream?v=1&title=..&server=..&username=..&password=..
 * The payload carries the subscription password in plain text by design —
 * whoever scans it owns the subscription — so the UI must warn before
 * showing it and must never persist the payload itself.
 */
export interface SubscriptionQrData {
    title: string;
    serverUrl: string;
    username: string;
    password: string;
}

export function encodeSubscriptionQr(data: SubscriptionQrData): string {
    const params = new URLSearchParams({
        v: '1',
        title: data.title.trim(),
        server: data.serverUrl.trim(),
        username: data.username,
        password: data.password,
    });
    return `nineplay://xtream?${params.toString()}`;
}

/** Returns null for anything that is not a complete, valid payload. */
export function decodeSubscriptionQr(
    payload: string
): SubscriptionQrData | null {
    try {
        const url = new URL(payload.trim());
        if (url.protocol !== 'nineplay:' || url.hostname !== 'xtream') {
            return null;
        }
        if (url.searchParams.get('v') !== '1') {
            return null;
        }
        const serverUrl = url.searchParams.get('server') ?? '';
        const username = url.searchParams.get('username') ?? '';
        const password = url.searchParams.get('password') ?? '';
        const title = url.searchParams.get('title') ?? '';
        const server = new URL(serverUrl);
        if (server.protocol !== 'http:' && server.protocol !== 'https:') {
            return null;
        }
        if (!username || !password) {
            return null;
        }
        return { title, serverUrl, username, password };
    } catch {
        return null;
    }
}
