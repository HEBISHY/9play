/**
 * Minimal HTTP client for the cloud-sync trial server.
 *
 * Assumed server contract (the server itself is out of scope here):
 *   GET    {baseUrl}/v1/vaults/{vaultId}   -> 200 {version, payload}
 *   PUT    {baseUrl}/v1/vaults/{vaultId}      {expectedVersion, payload}
 *                                          -> 200 {version} | 409 {currentVersion}
 *   DELETE {baseUrl}/v1/vaults/{vaultId}   -> 200/204
 * Every request carries `Authorization: Bearer <authToken>`. The payload
 * is the opaque base64 blob from encryptVaultPayload; the server never
 * sees plaintext or the encryption key.
 */

export type CloudSyncErrorKind =
    | 'notFound'
    | 'conflict'
    | 'unauthorized'
    | 'tooLarge'
    | 'rateLimited'
    | 'network'
    | 'server'
    | 'invalidResponse';

export class CloudSyncError extends Error {
    constructor(
        public readonly kind: CloudSyncErrorKind,
        message: string,
        public readonly status?: number,
        /** Server's current version, when a 409 response reports it. */
        public readonly currentVersion?: number
    ) {
        super(message);
        this.name = 'CloudSyncError';
    }
}

export interface RemoteVault {
    version: number;
    payload: string;
}

type FetchFn = typeof fetch;

export class CloudSyncClient {
    private readonly baseUrl: string;
    private readonly fetchFn: FetchFn;

    // The default wraps globalThis.fetch in an arrow instead of storing
    // it unbound: Chromium's fetch is a WebIDL operation on Window and
    // throws "Illegal invocation" when called as this.fetchFn(...).
    constructor(
        baseUrl: string,
        fetchFn: FetchFn = (input, init) => globalThis.fetch(input, init)
    ) {
        this.baseUrl = baseUrl.replace(/\/+$/, '');
        this.fetchFn = fetchFn;
    }

    async getVault(vaultId: string, authToken: string): Promise<RemoteVault> {
        const response = await this.request(vaultId, authToken, 'GET');
        const body = await this.readJson(response);
        if (
            typeof body?.['version'] !== 'number' ||
            typeof body?.['payload'] !== 'string'
        ) {
            throw new CloudSyncError(
                'invalidResponse',
                'vault response is missing version/payload',
                response.status
            );
        }
        return { version: body['version'] as number, payload: body['payload'] as string };
    }

    /** Compare-and-swap write: fails with kind 'conflict' on version drift. */
    async putVault(
        vaultId: string,
        authToken: string,
        expectedVersion: number,
        payload: string
    ): Promise<{ version: number }> {
        const response = await this.request(vaultId, authToken, 'PUT', {
            expectedVersion,
            payload,
        });
        const body = await this.readJson(response);
        if (typeof body?.['version'] !== 'number') {
            throw new CloudSyncError(
                'invalidResponse',
                'put response is missing version',
                response.status
            );
        }
        return { version: body['version'] as number };
    }

    async deleteVault(vaultId: string, authToken: string): Promise<void> {
        await this.request(vaultId, authToken, 'DELETE');
    }

    private async request(
        vaultId: string,
        authToken: string,
        method: string,
        body?: unknown
    ): Promise<Response> {
        let response: Response;
        try {
            response = await this.fetchFn(
                `${this.baseUrl}/v1/vaults/${encodeURIComponent(vaultId)}`,
                {
                    method,
                    headers: {
                        Authorization: `Bearer ${authToken}`,
                        ...(body === undefined
                            ? {}
                            : { 'Content-Type': 'application/json' }),
                    },
                    body: body === undefined ? undefined : JSON.stringify(body),
                }
            );
        } catch (error) {
            throw new CloudSyncError(
                'network',
                `network error: ${error instanceof Error ? error.message : String(error)}`
            );
        }
        if (response.ok) return response;
        throw await this.toError(response);
    }

    private async toError(response: Response): Promise<CloudSyncError> {
        const status = response.status;
        if (status === 404) {
            return new CloudSyncError('notFound', 'vault not found', status);
        }
        if (status === 409) {
            const body = await this.readJson(response).catch(() => undefined);
            return new CloudSyncError(
                'conflict',
                'vault version conflict',
                status,
                typeof body?.['currentVersion'] === 'number'
                    ? body['currentVersion']
                    : undefined
            );
        }
        if (status === 401 || status === 403) {
            return new CloudSyncError('unauthorized', 'unauthorized', status);
        }
        if (status === 413) {
            return new CloudSyncError('tooLarge', 'vault payload too large', status);
        }
        if (status === 429) {
            return new CloudSyncError('rateLimited', 'rate limited', status);
        }
        return new CloudSyncError('server', `server error ${status}`, status);
    }

    private async readJson(
        response: Response
    ): Promise<Record<string, unknown> | undefined> {
        try {
            const body: unknown = await response.json();
            return body && typeof body === 'object'
                ? (body as Record<string, unknown>)
                : undefined;
        } catch {
            return undefined;
        }
    }
}
