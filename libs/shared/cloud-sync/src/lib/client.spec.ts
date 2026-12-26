import { CloudSyncClient, CloudSyncError } from './client';

const jsonResponse = (status: number, body?: unknown): Response =>
    ({
        ok: status >= 200 && status < 300,
        status,
        json: async () => {
            if (body === undefined) throw new Error('no body');
            return body;
        },
    }) as Response;

describe('CloudSyncClient', () => {
    it('gets a vault with the Bearer header', async () => {
        const fetchFn = jest.fn(async () =>
            jsonResponse(200, { version: 3, payload: 'blob' })
        );
        const client = new CloudSyncClient(
            'https://sync.example.test/',
            fetchFn as unknown as typeof fetch
        );
        await expect(client.getVault('vault1', 'token1')).resolves.toEqual({
            version: 3,
            payload: 'blob',
        });
        expect(fetchFn).toHaveBeenCalledWith(
            'https://sync.example.test/v1/vaults/vault1',
            expect.objectContaining({
                method: 'GET',
                headers: { Authorization: 'Bearer token1' },
            })
        );
    });

    it('puts with CAS expectedVersion', async () => {
        const fetchFn = jest.fn(async () => jsonResponse(200, { version: 4 }));
        const client = new CloudSyncClient(
            'https://sync.example.test',
            fetchFn as unknown as typeof fetch
        );
        await expect(
            client.putVault('vault1', 'token1', 3, 'blob')
        ).resolves.toEqual({ version: 4 });
        const init = (fetchFn.mock.calls[0] as unknown[])[1] as RequestInit;
        expect(init.method).toBe('PUT');
        expect(JSON.parse(init.body as string)).toEqual({
            expectedVersion: 3,
            payload: 'blob',
        });
    });

    it('deletes a vault', async () => {
        const fetchFn = jest.fn(async () => jsonResponse(204));
        const client = new CloudSyncClient(
            'https://sync.example.test',
            fetchFn as unknown as typeof fetch
        );
        await expect(
            client.deleteVault('vault1', 'token1')
        ).resolves.toBeUndefined();
    });

    it.each([
        [404, 'notFound'],
        [401, 'unauthorized'],
        [403, 'unauthorized'],
        [413, 'tooLarge'],
        [429, 'rateLimited'],
        [500, 'server'],
    ])('maps HTTP %i to %s', async (status, kind) => {
        const client = new CloudSyncClient(
            'https://sync.example.test',
            (async () => jsonResponse(status)) as typeof fetch
        );
        const error = await client
            .getVault('vault1', 'token1')
            .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(CloudSyncError);
        expect((error as CloudSyncError).kind).toBe(kind);
        expect((error as CloudSyncError).status).toBe(status);
    });

    it('maps 409 to conflict with the current version', async () => {
        const client = new CloudSyncClient(
            'https://sync.example.test',
            (async () =>
                jsonResponse(409, { currentVersion: 7 })) as typeof fetch
        );
        const error = await client
            .putVault('vault1', 'token1', 3, 'blob')
            .catch((e: unknown) => e);
        expect((error as CloudSyncError).kind).toBe('conflict');
        expect((error as CloudSyncError).currentVersion).toBe(7);
    });

    it('maps a fetch throw to network', async () => {
        const client = new CloudSyncClient(
            'https://sync.example.test',
            (async () => {
                throw new Error('socket closed');
            }) as typeof fetch
        );
        const error = await client
            .getVault('vault1', 'token1')
            .catch((e: unknown) => e);
        expect((error as CloudSyncError).kind).toBe('network');
    });

    it('rejects a malformed success body', async () => {
        const client = new CloudSyncClient(
            'https://sync.example.test',
            (async () => jsonResponse(200, { nope: true })) as typeof fetch
        );
        const error = await client
            .getVault('vault1', 'token1')
            .catch((e: unknown) => e);
        expect((error as CloudSyncError).kind).toBe('invalidResponse');
    });
});
