import { generateKeyPairSync, randomBytes, randomUUID, type KeyObject } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startBlobsEmulator, type BlobsEmulator } from "../blobs/testing/blobs-emulator";
import type { DecisionStore } from "../blobs/write-decision";
import { Hh1BlobsAuthority } from "./hh1-authority-blobs";
import { checkContinuity, Hh1SinkUnresolved, recordText, type Verifier } from "./hh1-continuity";
import { Hh1CutWitness } from "./hh1-cut-witness";
import type { Hh1Projection } from "./hh1-durability";
import { encryptionKeyDigest, Hh1KeyRing, rootSign } from "./hh1-keys";
import { canonical, digest, sealCandidate, type Candidate, type Decision, type Header, type Request, type Signed } from "./hh1-proof";
import { Hh1CopyConflict, Hh1SecuredProjection } from "./hh1-secure";
import { Hh1BlobsSink } from "./hh1-sinks/blobs-sink";
import { Hh1DatabaseSink } from "./hh1-sinks/database-sink";
import { Hh1StorageSink } from "./hh1-sinks/storage-sink";
import { FakeCopyDatabase, FakeObjectStore } from "./testing/hh1-fake-stores";

// Vague 3, lot B — copies durables requises avant tout effet. Logique sur
// l'émulateur Blobs et les doubles S2/S3 ; le protocole complet avec la vraie
// projection PostgreSQL et la copie S3 réelle est dans hh1-secure.pg.test.ts.

const environment = "isolated";
let emulator: BlobsEmulator;
beforeAll(async () => { emulator = await startBlobsEmulator("atomic"); });
afterAll(async () => { await emulator.stop(); });

type World = { epoch: string; encryptionKey: Buffer; signingKey: KeyObject; verify: Verifier; store: string };
function world(): World {
  const pair = generateKeyPairSync("ed25519");
  const root = generateKeyPairSync("ed25519");
  const epoch = randomUUID();
  const encryptionKey = randomBytes(32);
  const ring = new Hh1KeyRing(environment, root.publicKey, [rootSign("key-certificate", { version: 1, environment, epoch, keyId: "k-1",
    validFrom: "2026-01-01T00:00:00.000Z", publicKey: pair.publicKey.export({ format: "der", type: "spki" }).toString("hex"),
    encryptionKeyDigest: encryptionKeyDigest(encryptionKey) }, root.privateKey)]);
  return { epoch, encryptionKey, signingKey: pair.privateKey, verify: (entry) => ring.assertDecision(entry), store: `hh1-${randomUUID()}` };
}
const authorityOf = (w: World, store: DecisionStore = emulator.store(w.store)) => new Hh1BlobsAuthority({ environment,
  epoch: w.epoch, keyId: "k-1", encryptionKey: w.encryptionKey, signingKey: w.signingKey, store, now: () => "2026-02-01T12:00:00.000Z" });

async function decide(a: Hh1BlobsAuthority, w: World): Promise<Signed<Decision>> {
  const request: Request = { operationId: randomUUID(), authorizationId: randomUUID(), actorId: randomUUID(), rightId: randomUUID(),
    kind: "issue", origin: "heritage_gift", provenanceRef: null, offerId: "intemporel", policyVersion: 1, extendUntil: null };
  const candidate: Candidate = { request, priorHash: null, priorExpiry: null, priorRevision: 0, priorOrigin: null,
    nextHash: "a".repeat(64), months: 12 };
  const header: Header = { version: 1, environment, epoch: w.epoch, operationId: request.operationId, generation: 1, keyId: "k-1",
    parametersDigest: digest(canonical(request)) };
  await a.admit(header, request.authorizationId);
  const reference = `${w.epoch}/${request.operationId}/1`;
  await a.create(reference, sealCandidate(header, candidate, w.encryptionKey));
  return a.confirm(header, digest((await a.read(reference))!), candidate, true);
}

function recordingProjection() {
  const applied: string[] = [];
  const projection: Hh1Projection = {
    reserve: async () => { throw new Error("non utilisé"); },
    advance: async () => undefined,
    apply: async (decision) => { applied.push(decision.operationId); return "applied"; },
  };
  return { projection, applied };
}

function setup(w: World, a: Hh1BlobsAuthority) {
  const objects = new FakeObjectStore();
  const db = new FakeCopyDatabase();
  const s2 = new Hh1StorageSink(objects);
  const s3 = new Hh1DatabaseSink(db, environment);
  const inner = recordingProjection();
  const alerts: Hh1CopyConflict[] = [];
  const secured = new Hh1SecuredProjection({ epoch: w.epoch, authority: a, receipts: a, projection: inner.projection,
    copies: [{ name: "S2", sink: s2 }, { name: "S3", sink: s3 }], verify: w.verify, onSafeMode: (c) => alerts.push(c) });
  return { objects, db, s2, s3, inner, secured, alerts };
}
const attestation = (entry: Signed<Decision>) => digest(canonical(entry));

describe("Vague 3, B — décision → copies requises → projection", () => {
  it("au moins deux copies distinctes sont exigées", () => {
    const w = world();
    const a = authorityOf(w);
    const sink = new Hh1StorageSink(new FakeObjectStore());
    const base = { epoch: w.epoch, authority: a, receipts: a, projection: recordingProjection().projection, verify: w.verify };
    expect(() => new Hh1SecuredProjection({ ...base, copies: [{ name: "S2", sink }] })).toThrow("two distinct");
    expect(() => new Hh1SecuredProjection({ ...base, copies: [{ name: "S2", sink }, { name: "S2", sink }] })).toThrow("two distinct");
  });

  it("l'effet n'a lieu qu'après les deux copies ; S1, S2 et S3 portent le même enregistrement ; continuité ok", async () => {
    const w = world();
    const a = authorityOf(w);
    const { s2, s3, inner, secured } = setup(w, a);
    for (let i = 0; i < 3; i++) {
      const entry = await decide(a, w);
      expect(await secured.apply(entry.value, attestation(entry))).toBe("applied");
    }
    expect(inner.applied).toHaveLength(3);
    const s1 = new Hh1BlobsSink(emulator.store(w.store));
    for (let rank = 1; rank <= 3; rank++) {
      const record = await s1.read(w.epoch, rank);
      expect(await s2.read(w.epoch, rank)).toBe(record);
      expect(await s3.read(w.epoch, rank)).toBe(record);
    }
    expect(await checkContinuity(w.epoch, { S1: s1, S2: s2, S3: s3 }, [], w.verify)).toMatchObject({ status: "ok", rank: 3 });
  });

  it("copie S3 indisponible : aucun effet, issue inconnue ; au retour, l'effet a lieu, la copie S2 n'est pas remplacée", async () => {
    const w = world();
    const a = authorityOf(w);
    const { objects, db, inner, secured } = setup(w, a);
    const entry = await decide(a, w);
    db.down = true;
    await expect(secured.apply(entry.value, attestation(entry))).rejects.toBeInstanceOf(Hh1SinkUnresolved);
    expect(inner.applied).toEqual([]);
    expect(objects.writes).toBe(1);
    const first = [...objects.objects.values()];
    db.down = false;
    expect(await secured.apply(entry.value, attestation(entry))).toBe("applied");
    expect([...objects.objects.values()]).toEqual(first);
    expect(inner.applied).toEqual([entry.value.operationId]);
  });

  it("copie différente au même rang (retour en arrière de S1) : aucun effet, mode sûr signalé, même si l'autre copie accepte", async () => {
    const w = world();
    const a = authorityOf(w);
    const { s2, inner, secured, alerts, db } = setup(w, a);
    const entry = await decide(a, w);
    const forged = recordText({ decision: { ...entry, value: { ...entry.value, decidedAt: "2026-02-02T00:00:00.000Z" } }, receipt: "{}" });
    await s2.put(w.epoch, 1, forged);
    await expect(secured.apply(entry.value, attestation(entry))).rejects.toBeInstanceOf(Hh1CopyConflict);
    expect(alerts.map((c) => [c.rank, c.copies])).toEqual([[1, ["S2"]]]);
    expect(inner.applied).toEqual([]);
    expect(db.rows.size).toBe(1); // S3 a accepté la vraie copie : sans effet tant que S2 diverge
  });

  it("attestation ou décision différente de la chaîne : refus sans rien copier", async () => {
    const w = world();
    const a = authorityOf(w);
    const { objects, db, inner, secured } = setup(w, a);
    const entry = await decide(a, w);
    await expect(secured.apply(entry.value, "0".repeat(64))).rejects.toThrow("not the chained one");
    await expect(secured.apply({ ...entry.value, accepted: false }, attestation(entry))).rejects.toThrow("not the chained one");
    expect(objects.writes + db.writes).toBe(0);
    expect(inner.applied).toEqual([]);
  });

  it("clé non certifiée par le trousseau : rien n'est copié ni appliqué", async () => {
    const w = world();
    const a = authorityOf(w);
    const { objects, db, inner, secured } = setup({ ...w, verify: world().verify }, a);
    const entry = await decide(a, w);
    await expect(secured.apply(entry.value, attestation(entry))).rejects.toThrow();
    expect(objects.writes + db.writes).toBe(0);
    expect(inner.applied).toEqual([]);
  });

  it("aucun appel Blobs de plus : la décision et le reçu viennent du cache de la même instance", async () => {
    const w = world();
    const inner = emulator.store(w.store);
    let calls = 0;
    const counting: DecisionStore = {
      set: (k, v, o) => { calls++; return inner.set(k, v, o); },
      getWithMetadata: (k, o) => { calls++; return inner.getWithMetadata(k, o); },
    };
    const a = authorityOf(w, counting);
    const { secured } = setup(w, a);
    const entry = await decide(a, w);
    await a.read(`${w.epoch}/${entry.value.operationId}/1`);
    calls = 0;
    await secured.apply(entry.value, attestation(entry));
    expect(calls).toBe(0);
  });
});

describe("Vague 3, B — témoin de coupe hors du projet dédié", () => {
  it("ne recule jamais ; un digest différent au même rang est refusé", async () => {
    const witness = new Hh1CutWitness(emulator.store(`witness-${randomUUID()}`), environment);
    const epoch = randomUUID();
    expect(await witness.latest(epoch)).toBeNull();
    expect(await witness.record(epoch, { rank: 3, digest: "a".repeat(64) })).toBe("advanced");
    expect(await witness.record(epoch, { rank: 2, digest: "b".repeat(64) })).toBe("unchanged");
    expect(await witness.record(epoch, { rank: 3, digest: "c".repeat(64) })).toBe("refused");
    expect(await witness.record(epoch, { rank: 5, digest: "d".repeat(64) })).toBe("advanced");
    expect(await witness.latest(epoch)).toEqual({ source: "cut-witness", rank: 5, digest: "d".repeat(64) });
  });

  it("publications concurrentes : la coupe finale est la plus haute", async () => {
    const store = `witness-${randomUUID()}`;
    const epoch = randomUUID();
    await Promise.all(Array.from({ length: 10 }, (_, i) =>
      new Hh1CutWitness(emulator.store(store), environment).record(epoch, { rank: i + 1, digest: String(i).repeat(64).slice(0, 64) })));
    expect((await new Hh1CutWitness(emulator.store(store), environment).latest(epoch))!.rank).toBe(10);
  });
});
