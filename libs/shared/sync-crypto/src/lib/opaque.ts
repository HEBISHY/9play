import { client, ready, server } from '@serenity-kit/opaque';
import { deriveKey } from './crypto';
import { assertAnchorCredentialBytes, type AnchorInput } from './normalize';

/**
 * Serenity OPAQUE 1.1.0 adapter, accepted only under its stated conditions.
 * It is not described as audited at 1.1.0 (2023 review predates RFC 9807
 * and this release). Argon2id parameters are explicit and bounded;
 * "rfc-recommended" is rejected. exportKey is only exposed after a
 * successful login finish (server authenticated by the protocol) and is
 * domain-separated before any use. Composition with external VOPRF remains
 * gated on specialised protocol review; this adapter does not wire it.
 */
export type OpaqueKeyStretching =
    | 'memory-constrained'
    | {
          'argon2id-custom': {
              iterations: number;
              memory: number;
              parallelism: number;
          };
      };

export function assertKeyStretching(config: OpaqueKeyStretching): void {
    if (config === 'memory-constrained') return;
    const custom = config['argon2id-custom'];
    const ok =
        custom.memory >= 8 * 1024 &&
        custom.memory <= 256 * 1024 &&
        custom.iterations >= 1 &&
        custom.iterations <= 10 &&
        custom.parallelism >= 1 &&
        custom.parallelism <= 8;
    if (!ok) throw new Error('argon2id parameters out of bounds');
}

export async function opaqueReady(): Promise<void> {
    await ready;
}
export function opaqueCreateServerSetup(): string {
    return server.createSetup();
}
function exactPassword(credentials: AnchorInput): string {
    assertAnchorCredentialBytes(credentials);
    return credentials.password;
}

export function opaqueStartRegistration(credentials: AnchorInput) {
    return client.startRegistration({ password: exactPassword(credentials) });
}
export function opaqueRegistrationResponse(
    serverSetup: string,
    userIdentifier: string,
    registrationRequest: string
) {
    return server.createRegistrationResponse({
        serverSetup,
        userIdentifier,
        registrationRequest,
    });
}
export function opaqueFinishRegistration(
    credentials: AnchorInput,
    registrationResponse: string,
    clientRegistrationState: string,
    keyStretching: OpaqueKeyStretching = 'memory-constrained'
) {
    assertKeyStretching(keyStretching);
    return client.finishRegistration({
        password: exactPassword(credentials),
        registrationResponse,
        clientRegistrationState,
        keyStretching,
    });
}
export function opaqueStartLogin(credentials: AnchorInput) {
    return client.startLogin({ password: exactPassword(credentials) });
}
/** registrationRecord=null yields a dummy-record login (existence hiding). */
export function opaqueLoginResponse(
    serverSetup: string,
    registrationRecord: string | null,
    startLoginRequest: string,
    userIdentifier: string
) {
    return server.startLogin({
        serverSetup,
        registrationRecord,
        startLoginRequest,
        userIdentifier,
    });
}
export function opaqueFinishLogin(
    clientLoginState: string,
    loginResponse: string,
    credentials: AnchorInput,
    keyStretching: OpaqueKeyStretching = 'memory-constrained'
) {
    assertKeyStretching(keyStretching);
    return client.finishLogin({
        clientLoginState,
        loginResponse,
        password: exactPassword(credentials),
        keyStretching,
    });
}
export function opaqueFinishServerLogin(
    serverLoginState: string,
    finishLoginRequest: string
) {
    return server.finishLogin({ serverLoginState, finishLoginRequest });
}
/** Domain-separated material from exportKey; never use exportKey raw. */
export function deriveFromExportKey(
    exportKeyBase64: string,
    label: string
): Uint8Array {
    const b64 = exportKeyBase64.replace(/-/g, '+').replace(/_/g, '/');
    const raw = Uint8Array.from(
        atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')),
        (c) => c.charCodeAt(0)
    );
    return deriveKey(raw, label);
}
