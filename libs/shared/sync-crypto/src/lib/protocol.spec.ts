import { fromHex, toHex } from './bytes';
import { createAnchorInput } from './normalize';
import {
    deriveFromExportKey,
    opaqueCreateServerSetup,
    opaqueFinishLogin,
    opaqueFinishRegistration,
    opaqueFinishServerLogin,
    opaqueLoginResponse,
    opaqueReady,
    opaqueRegistrationResponse,
    opaqueStartLogin,
    opaqueStartRegistration,
} from './opaque';
import { voprfBlind, voprfFinalize } from './voprf-client';

describe('VOPRF client RFC 9497 ristretto255-SHA512 vector', () => {
    it('finalises the Appendix A vector and rejects a bad proof', async () => {
        const pk = fromHex(
            'c803e2cc6b05fc15064549b5920659ca4a77b2cca6f04f6b357009335476ad4e'
        );
        const blind = fromHex(
            '64d37aed22a27f5191de1c1d69fadb899d8862b58eb4220029e036ec4c1f6706'
        );
        const blinded = fromHex(
            '863f330cc1a1259ed5a5998a23acfd37fb4351a793a5b3c090b642ddc439b945'
        );
        const evaluated = fromHex(
            'aa8fa048764d5623868679402ff6108d2521884fa138cd7f9c7669a9a014267e'
        );
        const proof = fromHex(
            'ddef93772692e535d1a53903db24367355cc2cc78de93b3be5a8ffcc6985dd066d4346421d17bf5117a2a1ff0fcb2a759f58a539dfbe857a40bce4cf49ec600d'
        );
        // FinalizeData framing: inputs, blinds, evaluation request.
        const state = new Uint8Array([
            0,
            1,
            0,
            1,
            0,
            0,
            1,
            ...blind,
            0,
            1,
            ...blinded,
        ]);
        const output = await voprfFinalize(pk, state, evaluated, proof);
        expect(toHex(output)).toBe(
            'b58cfbe118e0cb94d79b5fd6a6dafb98764dff49c14e1770b566e42402da1a7da4d8527693914139caee5bd03903af43a491351d23b430948dd50cde10d32b3c'
        );
        const badProof = Uint8Array.from(proof);
        badProof[0] ^= 1;
        await expect(
            voprfFinalize(pk, state, evaluated, badProof)
        ).rejects.toThrow();
    });
    it('blinds to a 32-byte element', async () => {
        const pk = fromHex(
            'c803e2cc6b05fc15064549b5920659ca4a77b2cca6f04f6b357009335476ad4e'
        );
        const result = await voprfBlind(
            pk,
            new TextEncoder().encode('synthetic-anchor')
        );
        expect(result.blindedElement).toHaveLength(32);
    });
});

describe('OPAQUE adapter (synthetic, local)', () => {
    const ksf = {
        'argon2id-custom': { iterations: 1, memory: 8 * 1024, parallelism: 1 },
    } as const;
    it('registers, logs in, rejects wrong password and dummy record', async () => {
        await opaqueReady();
        const setup = opaqueCreateServerSetup();
        const credentials = createAnchorInput(
            'example.com',
            ' synthetic-user ',
            ' synthetic-password-42 '
        );
        const start = opaqueStartRegistration(credentials);
        const response = opaqueRegistrationResponse(
            setup,
            'vault-synthetic',
            start.registrationRequest
        );
        const finished = opaqueFinishRegistration(
            credentials,
            response.registrationResponse,
            start.clientRegistrationState,
            ksf
        );
        expect(finished.registrationRecord.length).toBeGreaterThan(0);

        const login = opaqueStartLogin(credentials);
        const loginResponse = opaqueLoginResponse(
            setup,
            finished.registrationRecord,
            login.startLoginRequest,
            'vault-synthetic'
        );
        const clientFinish = opaqueFinishLogin(
            login.clientLoginState,
            loginResponse.loginResponse,
            credentials,
            ksf
        );
        if (!clientFinish) throw new Error('login failed');
        const serverFinish = opaqueFinishServerLogin(
            loginResponse.serverLoginState,
            clientFinish.finishLoginRequest
        );
        expect(serverFinish.sessionKey).toBe(clientFinish.sessionKey);
        expect(
            deriveFromExportKey(
                clientFinish.exportKey,
                '9play-sync/v1/vmk-wrap'
            )
        ).toHaveLength(32);

        const wrongCredentials = createAnchorInput(
            'example.com',
            ' synthetic-user ',
            'wrong-synthetic-password'
        );
        const wrong = opaqueStartLogin(wrongCredentials);
        const wrongResponse = opaqueLoginResponse(
            setup,
            finished.registrationRecord,
            wrong.startLoginRequest,
            'vault-synthetic'
        );
        expect(
            opaqueFinishLogin(
                wrong.clientLoginState,
                wrongResponse.loginResponse,
                wrongCredentials,
                ksf
            )
        ).toBeUndefined();

        const dummy = opaqueStartLogin(credentials);
        const dummyResponse = opaqueLoginResponse(
            setup,
            null,
            dummy.startLoginRequest,
            'vault-absent'
        );
        expect(dummyResponse.loginResponse.length).toBe(
            loginResponse.loginResponse.length
        );
        expect(
            opaqueFinishLogin(
                dummy.clientLoginState,
                dummyResponse.loginResponse,
                credentials,
                ksf
            )
        ).toBeUndefined();
    }, 60000);
});
