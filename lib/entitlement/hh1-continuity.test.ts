import { generateKeyPairSync, randomBytes, randomUUID, sign, type KeyObject } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startBlobsEmulator, type BlobsEmulator } from "../blobs/testing/blobs-emulator";
import { Hh1BlobsAuthority } from "./hh1-authority-blobs";
import {
  checkContinuity, rebuild, recordText, requiresSafeMode, type Hh1Record, type Hh1Sink, type Verifier, type Witness,
} from "./hh1-continuity";
import { encryptionKeyDigest, Hh1KeyRing, rootSign } from "./hh1-keys";
import { canonical, digest, sealCandidate, verifySigned, type Candidate, type Decision, type Header, type Request } from "./hh1-proof";
import { Hh1BlobsSink } from "./hh1-sinks/blobs-sink";
import { MemorySink } from "./hh1-sinks/memory-sink";

// B2.4 — continuité, détection et reconstruction sur stockages simulés : S1
// sur l'émulateur Blobs (vrai client), S2 et S3 en mémoire, ancrages Stripe
// comme témoins. La chaîne est produite par l'adaptateur B2.3 réel.

const environment = "isolated";
let emulator: BlobsEmulator;
beforeAll(async () => { emulator = await startBlobsEmulator("atomic"); });
afterAll(async () => { await emulator.stop(); });

type World = { epoch: string; keyId: string; encryptionKey: Buffer; signingKey: KeyObject; publicKey: KeyObject; ring: Hh1KeyRing;
  rootKey: KeyObject; verify: Verifier };
function world(): World {
  const pair = generateKeyPairSync("ed25519");
  const root = generateKeyPairSync("ed25519");
  const epoch = randomUUID();
  const encryptionKey = randomBytes(32);
  const certificate = rootSign("key-certificate", { version: 1, environment, epoch, keyId: "k-1",
    validFrom: "2026-01-01T00:00:00.000Z", publicKey: pair.publicKey.export({ format: "der", type: "spki" }).toString("hex"),
    encryptionKeyDigest: encryptionKeyDigest(encryptionKey) }, root.privateKey);
  const ring = new Hh1KeyRing(environment, root.publicKey, [certificate]);
  return { epoch, keyId: "k-1", encryptionKey, signingKey: pair.privateKey, publicKey: pair.publicKey, ring,
    rootKey: root.privateKey, verify: (entry) => ring.assertDecision(entry) };
}
const authorityOn = (w: World, store: string) => new Hh1BlobsAuthority({ environment, epoch: w.epoch, keyId: w.keyId,
  encryptionKey: w.encryptionKey, signingKey: w.signingKey, store: emulator.store(store), now: () => "2026-02-01T12:00:00.000Z" });

async function decide(a: Hh1BlobsAuthority, w: World) {
  const request: Request = { operationId: randomUUID(), authorizationId: randomUUID(), actorId: randomUUID(), rightId: randomUUID(),
    kind: "issue", origin: "heritage_gift", provenanceRef: null, offerId: "intemporel", policyVersion: 1, extendUntil: null };
  const candidate: Candidate = { request, priorHash: null, priorExpiry: null, priorRevision: 0, priorOrigin: null,
    nextHash: "a".repeat(64), months: 12 };
  const header: Header = { version: 1, environment, epoch: w.epoch, operationId: request.operationId, generation: 1,
    keyId: w.keyId, parametersDigest: digest(canonical(request)) };
  await a.admit(header, request.authorizationId);
  const reference = `${w.epoch}/${request.operationId}/1`;
  await a.create(reference, sealCandidate(header, candidate, w.encryptionKey));
  return a.confirm(header, digest((await a.read(reference))!), candidate, true);
}

/** Produit une chaîne de `n` décisions dans S1 d'origine et rend ses enregistrements (décision + reçu). */
async function history(w: World, n: number) {
  const store = `hh1-${randomUUID()}`;
  const a = authorityOn(w, store);
  for (let i = 0; i < n; i++) await decide(a, w);
  const records: string[] = [];
  for (let rank = 1; rank <= n; rank++) {
    const decision = (await a.at(rank))!;
    const receipt = (await a.read(`${w.epoch}/${decision.value.operationId}/${decision.value.generation}`))!;
    records.push(recordText({ decision, receipt }));
  }
  return { store, records };
}
const digestOf = (record: string) => digest(canonical((JSON.parse(record) as Hh1Record).decision.value));
const anchor = (records: string[], rank: number): Witness => ({ source: "stripe", rank, digest: digestOf(records[rank - 1]) });
async function memory(w: World, records: string[], upTo = records.length) {
  const sink = new MemorySink();
  for (let rank = 1; rank <= upTo; rank++) await sink.put(w.epoch, rank, records[rank - 1]);
  return sink;
}

describe("CR-4.1 — double sinistre : Blobs perdu, base revenue à T, Storage complet", () => {
  it("behind, puis reconstruction complète vérifiée : S1 relisible par l'adaptateur, tête gelée", async () => {
    const w = world();
    const { records } = await history(w, 6);
    const lost = `hh1-${randomUUID()}`; // S1 vide : nouveau store, l'ancien est perdu.
    const sources: Record<string, Hh1Sink> = {
      s1: new Hh1BlobsSink(emulator.store(lost)), s2: await memory(w, records), s3: await memory(w, records, 3) };
    const witnesses = [anchor(records, 5)];
    const detected = await checkContinuity(w.epoch, sources, witnesses, w.verify);
    expect(detected).toMatchObject({ status: "behind", rank: 6, behind: [{ source: "s1", rank: 0 }, { source: "s3", rank: 3 }] });
    expect(requiresSafeMode(detected)).toBe(true);

    expect(await rebuild(w.epoch, "s1", sources, witnesses, w.verify)).toMatchObject({ rebuilt: true, written: 6 });
    expect(await rebuild(w.epoch, "s3", sources, witnesses, w.verify)).toMatchObject({ rebuilt: true, written: 3 });
    const final = await checkContinuity(w.epoch, sources, witnesses, w.verify);
    expect(final).toMatchObject({ status: "ok", rank: 6 });
    expect(requiresSafeMode(final)).toBe(false);

    // L'adaptateur relit la chaîne reconstruite : tête gelée (réouverture = nouvelle époque), décisions refusées.
    const restored = authorityOn(w, lost);
    const head = verifySigned("head", await restored.head(randomUUID()), w.publicKey);
    expect(head).toMatchObject({ frozen: true, rank: 6, digest: digestOf(records[5]) });
    await expect(decide(restored, w)).rejects.toThrow("HH1 authority frozen");
    const first = JSON.parse(records[0]) as Hh1Record;
    expect(canonical((await restored.decision(first.decision.value.operationId))!)).toBe(canonical(first.decision));
  });

  it("reconstruction interrompue puis reprise : même résultat, aucun conflit (CR-4.6)", async () => {
    const w = world();
    const { records } = await history(w, 5);
    const s3 = await memory(w, records, 1);
    s3.failAfter = 3; // 1 écriture de remplissage + 2 rangs reconstruits, puis panne.
    const sources: Record<string, Hh1Sink> = { s2: await memory(w, records), s3 };
    const witnesses = [anchor(records, 4)];
    await expect(rebuild(w.epoch, "s3", sources, witnesses, w.verify)).rejects.toThrow("puits interrompu");
    expect(await s3.maxRank(w.epoch)).toBe(3);
    s3.failAfter = null;
    expect(await rebuild(w.epoch, "s3", sources, witnesses, w.verify)).toMatchObject({ rebuilt: true, written: 2 });
    expect(await rebuild(w.epoch, "s3", sources, witnesses, w.verify)).toMatchObject({ rebuilt: true, written: 0 });
    expect(await checkContinuity(w.epoch, sources, witnesses, w.verify)).toMatchObject({ status: "ok", rank: 5 });
  });

  it("une reconstruction S1 interrompue reprend sur l'émulateur sans doublon", async () => {
    const w = world();
    const { records } = await history(w, 4);
    const lost = `hh1-${randomUUID()}`;
    // Écriture ET relecture coupées : l'issue est inconnue (le SDK épuise ses 6 tentatives à chaque fois).
    const faults = [...Array.from({ length: 6 }, () => ({ kind: "reset" as const, method: "PUT" as const })),
      ...Array.from({ length: 6 }, () => ({ kind: "reset" as const, method: "GET" as const }))];
    const witnesses = [anchor(records, 4)];
    const s2 = await memory(w, records);
    // Premier essai : lectures et écritures coupées → la reconstruction s'interrompt (analyse ou écriture).
    await expect(rebuild(w.epoch, "s1", { s1: new Hh1BlobsSink(emulator.store(lost, { faults })), s2 }, witnesses, w.verify))
      .rejects.toThrow(/unresolved|coupée/);
    expect(await rebuild(w.epoch, "s1", { s1: new Hh1BlobsSink(emulator.store(lost)), s2 }, witnesses, w.verify))
      .toMatchObject({ rebuilt: true });
    expect(verifySigned("head", await authorityOn(w, lost).head(randomUUID()), w.publicKey).rank).toBe(4);
  });
});

describe("Exigence 5 — toute reconstruction dont la complétude n'est pas démontrée est refusée", () => {
  it("CR-4.2 — trou réel : gap, aucune écriture", async () => {
    const w = world();
    const { records } = await history(w, 5);
    const s2 = await memory(w, records);
    s2.records.delete(`${w.epoch}/3`);
    const s1 = new MemorySink();
    const sources = { s1, s2, s3: await memory(w, records, 2) };
    const witnesses = [anchor(records, 2)];
    expect(await checkContinuity(w.epoch, sources, witnesses, w.verify)).toMatchObject({ status: "gap",
      missing: [{ source: "s2", ranks: [3] }] });
    expect(await rebuild(w.epoch, "s1", sources, witnesses, w.verify)).toMatchObject({ rebuilt: false, reason: "continuity gap" });
    expect(s1.records.size).toBe(0);
  });

  it("CR-4.5 — ancrage Stripe non couvert par aucune source (perte de queue partout) : gap, refus", async () => {
    const w = world();
    const { records } = await history(w, 6);
    const s1 = new MemorySink();
    const sources = { s1, s2: await memory(w, records, 4), s3: await memory(w, records, 4) };
    const witnesses = [anchor(records, 5)];
    expect(await checkContinuity(w.epoch, sources, witnesses, w.verify)).toMatchObject({ status: "gap",
      uncovered: [{ source: "stripe", rank: 5 }] });
    expect(await rebuild(w.epoch, "s1", sources, witnesses, w.verify)).toMatchObject({ rebuilt: false });
    expect(s1.records.size).toBe(0);
  });

  it("témoin au bon rang mais mauvais digest : gap, refus", async () => {
    const w = world();
    const { records } = await history(w, 3);
    const sources = { s1: new MemorySink(), s2: await memory(w, records) };
    expect(await rebuild(w.epoch, "s1", sources, [{ source: "stripe", rank: 2, digest: "0".repeat(64) }], w.verify))
      .toMatchObject({ rebuilt: false, reason: "continuity gap" });
  });

  it("aucun témoin indépendant : refus, même si les copies semblent cohérentes", async () => {
    const w = world();
    const { records } = await history(w, 3);
    const s1 = new MemorySink();
    expect(await rebuild(w.epoch, "s1", { s1, s2: await memory(w, records) }, [], w.verify))
      .toMatchObject({ rebuilt: false, reason: "completeness not demonstrable without an independent witness" });
    expect(s1.records.size).toBe(0);
  });

  it("S1 annonce plus de rangs qu'il n'en contient (tête au rang 4, rangs 3-4 perdus) : gap", async () => {
    const w = world();
    const { store, records } = await history(w, 4);
    for (const rank of [3, 4]) await emulator.store(store).delete(`hh1/${w.epoch}/rank/${rank}`);
    const sources = { s1: new Hh1BlobsSink(emulator.store(store)), s2: await memory(w, records, 2) };
    expect(await checkContinuity(w.epoch, sources, [anchor(records, 2)], w.verify)).toMatchObject({ status: "gap",
      missing: [{ source: "s1", ranks: [3, 4] }] });
  });

  it("rang présent sans son reçu : compté comme perte (gap), jamais reconstruit tel quel", async () => {
    const w = world();
    const { store, records } = await history(w, 3);
    const lost = (JSON.parse(records[1]) as Hh1Record).decision.value;
    await emulator.store(store).delete(`hh1/${w.epoch}/receipt/${lost.operationId}/1`);
    const sources = { s1: new Hh1BlobsSink(emulator.store(store)), s2: await memory(w, records) };
    expect(await checkContinuity(w.epoch, sources, [anchor(records, 3)], w.verify)).toMatchObject({ status: "gap",
      missing: [{ source: "s1", ranks: [2] }] });
  });
});

describe("CR-4.3 et exigence 6 — falsification, équivoque, clé compromise : divergent, rejet", () => {
  it("reçu falsifié dans une copie : divergent, la copie est rejetée", async () => {
    const w = world();
    const { records } = await history(w, 3);
    const forged = JSON.parse(records[1]) as Hh1Record;
    const s3 = await memory(w, records, 1);
    // Falsification déterministe : le premier chiffre du tag est toujours changé.
    const tamperedReceipt = forged.receipt.replace(/"tag":"(.)/, (_m, c: string) => `"tag":"${c === "0" ? "1" : "0"}`);
    expect(tamperedReceipt).not.toBe(forged.receipt);
    await s3.put(w.epoch, 2, recordText({ ...forged, receipt: tamperedReceipt }));
    const s1 = new MemorySink();
    const sources = { s1, s2: await memory(w, records), s3 };
    expect(await checkContinuity(w.epoch, sources, [anchor(records, 3)], w.verify)).toMatchObject({ status: "divergent", rank: 2,
      sources: ["s3"], reason: "receipt does not match the decision" });
    expect(await rebuild(w.epoch, "s1", sources, [anchor(records, 3)], w.verify)).toMatchObject({ rebuilt: false });
    expect(s1.records.size).toBe(0);
  });

  it("décision signée par une clé non certifiée : divergent", async () => {
    const w = world();
    const { records } = await history(w, 2);
    const original = JSON.parse(records[1]) as Hh1Record;
    const stranger = generateKeyPairSync("ed25519").privateKey;
    const resigned = { value: original.decision.value, signature: sign(null,
      Buffer.from(`heritage-hh1-v1:decision:\n${canonical(original.decision.value)}`), stranger).toString("hex") };
    const s3 = await memory(w, records, 1);
    await s3.put(w.epoch, 2, recordText({ ...original, decision: resigned }));
    expect(await checkContinuity(w.epoch, { s2: await memory(w, records), s3 }, [], w.verify))
      .toMatchObject({ status: "divergent", rank: 2, reason: "signature or key rejected" });
  });

  it("équivoque : deux décisions valides différentes au même rang (clé détournée) → divergent", async () => {
    const w = world();
    const { records } = await history(w, 3);
    const original = JSON.parse(records[2]) as Hh1Record;
    const other: Decision = { ...original.decision.value, operationId: randomUUID() };
    const twin = { value: other, signature: sign(null, Buffer.from(`heritage-hh1-v1:decision:\n${canonical(other)}`),
      w.signingKey).toString("hex") };
    const s3 = await memory(w, records, 2);
    await s3.put(w.epoch, 3, recordText({ decision: twin, receipt: original.receipt }));
    expect(await checkContinuity(w.epoch, { s2: await memory(w, records), s3 }, [], w.verify))
      .toMatchObject({ status: "divergent", rank: 3, reason: "two valid records for one rank" });
  });

  it("clé compromise : les décisions au-delà de la coupe de confiance sont rejetées, même antidatées", async () => {
    const w = world();
    const { records } = await history(w, 5);
    const cut = { rank: 3, digest: digestOf(records[2]) };
    const root = generateKeyPairSync("ed25519");
    const ring = new Hh1KeyRing(environment, root.publicKey, [rootSign("key-certificate", { version: 1, environment,
      epoch: w.epoch, keyId: w.keyId, validFrom: "2026-01-01T00:00:00.000Z",
      publicKey: w.publicKey.export({ format: "der", type: "spki" }).toString("hex"),
      encryptionKeyDigest: encryptionKeyDigest(w.encryptionKey) }, root.privateKey)],
    [rootSign("key-revocation", { version: 1, environment, keyId: w.keyId, revokedAt: "2026-12-01T00:00:00.000Z",
      reason: "compromise", trustedCut: cut }, root.privateKey)]);
    const verify: Verifier = (entry) => ring.assertDecision(entry);
    const sources = { s1: new MemorySink(), s2: await memory(w, records) };
    // Les rangs 4 et 5 (decidedAt antérieur à la révocation) sont rejetés : divergent, mode sûr, aucune reconstruction.
    expect(await checkContinuity(w.epoch, sources, [], verify)).toMatchObject({ status: "divergent", rank: 4,
      reason: "signature or key rejected" });
    expect(await rebuild(w.epoch, "s1", sources, [{ source: "cut", ...cut }], verify)).toMatchObject({ rebuilt: false });
    // Limitée à la coupe, la chaîne est vérifiable et la coupe, utilisée comme témoin, est couverte.
    const trusted = { s1: new MemorySink(), s2: await memory(w, records, 3) };
    expect(await checkContinuity(w.epoch, trusted, [{ source: "cut", ...cut }], verify)).toMatchObject({ status: "behind", rank: 3 });
    expect(await rebuild(w.epoch, "s1", trusted, [{ source: "cut", ...cut }], verify)).toMatchObject({ rebuilt: true, written: 3 });
  });
});
