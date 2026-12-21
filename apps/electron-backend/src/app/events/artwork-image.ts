import { normalizeArtworkUrl } from '@iptvnator/shared/interfaces';
import {
    DOWNLOAD_ARTWORK_MAX_IMAGE_BYTES,
    type DownloadArtworkExtension,
} from '../services/download-artwork-store';
import { requestWithValidatedRedirects } from '../util/validated-axios';
import { sniffDownloadArtworkExtension } from './database/download-artwork-fetch';
import { isPrivateNetworkUrlAccessAllowed } from './url-safety';

const ARTWORK_REQUEST_TIMEOUT_MS = 15_000;

/**
 * A plain browser User-Agent, deliberately without the Electron/app token
 * Chromium sends for `<img>` requests: artwork CDNs and panel WAFs that
 * hotlink-protect by User-Agent reject the Electron token while serving
 * the same URL to browsers and native players.
 */
const ARTWORK_USER_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const MIME_BY_EXTENSION: Record<DownloadArtworkExtension, string> = {
    avif: 'image/avif',
    bmp: 'image/bmp',
    gif: 'image/gif',
    jpg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
};

export type ArtworkImageRequest = typeof requestWithValidatedRedirects;

/**
 * Fallback for posters Chromium refused to load directly (hotlink
 * protection keyed on the Electron User-Agent or missing Referer, a wrong
 * Content-Type the opaque-response blocker rejects, …). Native players
 * fetch the bytes themselves and sniff the format; this does the same in
 * the main process and hands the renderer a data URL.
 *
 * The response Content-Type is not trusted: panels routinely serve WebP
 * bytes as `application/octet-stream` or a `.jpg` path, so the magic
 * bytes decide. Returns null for anything that is not a supported raster
 * image within the size ceiling — never throws, never logs the URL
 * (provider artwork paths can identify accounts).
 */
export async function fetchArtworkImageDataUrl(
    value: unknown,
    request: ArtworkImageRequest = requestWithValidatedRedirects
): Promise<string | null> {
    const normalized =
        typeof value === 'string' ? normalizeArtworkUrl(value) : undefined;
    if (!normalized || !/^https?:/i.test(normalized)) return null;

    let origin: string;
    try {
        const url = new URL(normalized);
        if (url.username || url.password) return null;
        origin = url.origin;
    } catch {
        return null;
    }

    try {
        const response = await request<ArrayBuffer>(
            normalized,
            {
                headers: {
                    Accept: 'image/avif,image/webp,image/*,*/*;q=0.8',
                    // Same-site Referer: the shape hotlink protection
                    // allows, unlike the empty Referer of a file:// page.
                    Referer: `${origin}/`,
                    'User-Agent': ARTWORK_USER_AGENT,
                },
                maxBodyLength: DOWNLOAD_ARTWORK_MAX_IMAGE_BYTES,
                maxContentLength: DOWNLOAD_ARTWORK_MAX_IMAGE_BYTES,
                method: 'GET',
                responseType: 'arraybuffer',
                timeout: ARTWORK_REQUEST_TIMEOUT_MS,
            },
            isPrivateNetworkUrlAccessAllowed()
                ? {
                      allowPrivateNetworkRedirects: false,
                      allowPrivateNetworks: true,
                      pinAllowedPrivateNetworkHosts: true,
                  }
                : {}
        );
        const bytes = Buffer.from(response.data);
        if (
            bytes.byteLength === 0 ||
            bytes.byteLength > DOWNLOAD_ARTWORK_MAX_IMAGE_BYTES
        ) {
            return null;
        }
        const extension = sniffDownloadArtworkExtension(bytes);
        if (!extension) return null;
        return `data:${MIME_BY_EXTENSION[extension]};base64,${bytes.toString('base64')}`;
    } catch {
        return null;
    }
}
