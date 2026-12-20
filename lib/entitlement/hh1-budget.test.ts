import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startBlobsEmulator, type BlobsEmulator } from "../blobs/testing/blobs-emulator";
import { HH1_DECISION_CALLS, HH1_DECISION_CALLS_TRUST_ACK } from "../blobs/testing/latency-model";
import type { DecisionStore } from "../blobs/write-decision";
import { Hh1BlobsAuthority } from "./hh1-authority-blobs";
import { canonical, digest, sealCandidate, type Candidate, type Header, type Request } from "./hh1-proof";

// B2.7 — le modèle de budget (latency-model.ts) repose sur le nombre réel
// d'appels Blobs d'une décision : ce test le mesure sur l'adaptateur et le
// verrouille. Toute évolution de l'adaptateur qui change ce coût doit mettre
// à jour le modèle (docs/hh1-t5b2-vague3.md §4, réserve R2 de vague 2).

let emulator: BlobsEmulator;
beforeAll(async () => { emulator = await startBlobsEmulator("atomic"); });
afterAll(async () => { await emulator.stop(); });

describe.each([
  { mode: "relecture systématique", trustAck: false, expected: HH1_DECISION_CALLS },
  { mode: "trustAck (C2)", trustAck: true, expected: HH1_DECISION_CALLS_TRUST_ACK },
])("B2.7 / vague 3 — coût d'une décision HH1 ($mode)", ({ trustAck, expected }) => {
  it(`${expected.writes} écritures et ${expected.strongReads} lectures fortes sur le parcours complet de Hh1Durability.execute`, async () => {
    const pair = generateKeyPairSync("ed25519");
    const epoch = randomUUID();
    const encryptionKey = randomBytes(32);
    const name = `hh1-${randomUUID()}`;
    const authority = (store: DecisionStore) => new Hh1BlobsAuthority({ environment: "isolated", epoch, keyId: "k",
      encryptionKey, signingKey: pair.privateKey, store, now: () => "2026-02-01T12:00:00.000Z", trustAck });
    const decide = async (a: Hh1BlobsAuthority) => {
      const request: Request = { operationId: randomUUID(), authorizationId: randomUUID(), actorId: randomUUID(),
        rightId: randomUUID(), kind: "issue", origin: "heritage_gift", provenanceRef: null, offerId: "intemporel",
        policyVersion: 1, extendUntil: null };
      const candidate: Candidate = { request, priorHash: null, priorExpiry: null, priorRevision: 0, priorOrigin: null,
        nextHash: "a".repeat(64), months: 12 };
      const header: Header = { version: 1, environment: "isolated", epoch, operationId: request.operationId, generation: 1,
        keyId: "k", parametersDigest: digest(canonical(request)) };
      const reference = `${epoch}/${request.operationId}/1`;
      // Parcours d'execute : décision existante ?, admission, reçu, relecture, confirmation, relecture du reçu (readDecision).
      expect(await a.decision(request.operationId)).toBeNull();
      await a.admit(header, request.authorizationId);
      await a.create(reference, sealCandidate(header, candidate, encryptionKey));
      const decided = await a.confirm(header, digest((await a.read(reference))!), candidate, true);
      await a.read(reference);
      return decided;
    };
    // Chaîne non vide et tête à jour, comme en régime établi.
    for (let i = 0; i < 2; i++) await decide(authority(emulator.store(name)));
    const counts = { writes: 0, strongReads: 0 };
    const inner = emulator.store(name);
    const counting: DecisionStore = {
      set: (key, value, options) => { counts.writes++; return inner.set(key, value, options); },
      getWithMetadata: (key, options) => { counts.strongReads++; return inner.getWithMetadata(key, options); },
    };
    expect((await decide(authority(counting))).value.rank).toBe(3);
    expect(counts).toEqual(expected);
  });
});
