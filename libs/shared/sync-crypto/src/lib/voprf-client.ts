import {
    Evaluation,
    FinalizeData,
    Oprf,
    VOPRFClient,
} from '@cloudflare/voprf-ts';
import { CryptoNoble } from '@cloudflare/voprf-ts/crypto-noble';
import { assertLength } from './bytes';

/**
 * Client-only VOPRF (ristretto255-SHA512, mode 0x01).
 * No server evaluator is exported or approved: JavaScript constant-time
 * behaviour is not guaranteed, and a guessing budget does not cure that.
 * The server evaluator remains an independent, gated choice.
 */
export interface VoprfBlindResult {
    blindedElement: Uint8Array;
    finalizeState: Uint8Array;
}

function client(serverPublicKey: Uint8Array): VOPRFClient {
    assertLength('server public key', serverPublicKey, 32);
    Oprf.Crypto = CryptoNoble;
    return new VOPRFClient(Oprf.Suite.RISTRETTO255_SHA512, serverPublicKey);
}

export async function voprfBlind(
    serverPublicKey: Uint8Array,
    input: Uint8Array
): Promise<VoprfBlindResult> {
    const [finalizeData, request] = await client(serverPublicKey).blind([
        input,
    ]);
    return {
        blindedElement: request.blinded[0].serialize(),
        finalizeState: finalizeData.serialize(),
    };
}

/** Verify the DLEQ proof and finalise. Evaluation = element(32) || proof(64). */
export async function voprfFinalize(
    serverPublicKey: Uint8Array,
    finalizeState: Uint8Array,
    evaluatedElement: Uint8Array,
    proof: Uint8Array
): Promise<Uint8Array> {
    assertLength('evaluated element', evaluatedElement, 32);
    assertLength('proof', proof, 64);
    Oprf.Crypto = CryptoNoble;
    const finalizeData = FinalizeData.deserialize(
        Oprf.Suite.RISTRETTO255_SHA512,
        finalizeState
    );
    const serialized = new Uint8Array(2 + 32 + 1 + 64);
    serialized.set([0, 1], 0);
    serialized.set(evaluatedElement, 2);
    serialized[34] = Oprf.Mode.VOPRF;
    serialized.set(proof, 35);
    const evaluation = Evaluation.deserialize(
        Oprf.Suite.RISTRETTO255_SHA512,
        serialized
    );
    const [output] = await client(serverPublicKey).finalize(
        finalizeData,
        evaluation
    );
    return output;
}
