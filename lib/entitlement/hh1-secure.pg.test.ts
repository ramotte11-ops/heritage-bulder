import { generateKeyPairSync, randomBytes, randomUUID, type KeyObject } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startBlobsEmulator, type BlobsEmulator } from "../blobs/testing/blobs-emulator";
import type { DecisionStore } from "../blobs/write-decision";
import { Hh1BlobsAuthority } from "./hh1-authority-blobs";
import { checkContinuity, rebuild, type Verifier, type Witness } from "./hh1-continuity";
import { Hh1CutWitness } from "./hh1-cut-witness";
import { Hh1Durability, type Hh1Projection } from "./hh1-durability";
import { encryptionKeyDigest, Hh1KeyRing, rootSign } from "./hh1-keys";
import { canonical, digest, type Request } from "./hh1-proof";
import { reconcile } from "./hh1-reconcile";
import { Hh1CopyConflict, Hh1SecuredProjection } from "./hh1-secure";
import { Hh1BlobsSink } from "./hh1-sinks/blobs-sink";
import { Hh1DatabaseSink, type Hh1CopyDatabase } from "./hh1-sinks/database-sink";
import { Hh1StorageSink, storagePrefix } from "./hh1-sinks/storage-sink";
import { FakeObjectStore, type Fault } from "./testing/hh1-fake-stores";
import { pgBin, S3_DRAFT, sqlLiteral, startHh1Database, type Hh1Database } from "./testing/hh1-pg-harness";

// Vague 3, lot B — décision → copies durables requises → projection →
// confirmation, de bout en bout : autorité Blobs (émulateur, vrai client),
// copie S3 RÉELLE (brouillon appliqué dans une base PostgreSQL jetable
// locale), copie S2 sur son double, vraie projection HH1.

const environment = "isolated";
const issue = (): Request => ({ operationId: randomUUID(), authorizationId: randomUUID(), actorId: randomUUID(),
  rightId: randomUUID(), kind: "issue", origin: "heritage_gift", provenanceRef: null, offerId: "intemporel", policyVersion: 1,
  extendUntil: null });

/** Processus qui meurt à la n-ième écriture Blobs, avant l'effet ou juste après (réponse perdue). */
function dyingStore(inner: DecisionStore, budget: number, mode: Fault): DecisionStore {
  let writes = 0;
  let dead = false;
  return {
    async set(key, value, options) {
      if (dead) throw new Error("processus interrompu");
      if (writes === budget) {
        dead = true;
        if (mode === "after") await inner.set(key, value, options);
        throw new Error("processus interrompu");
      }
      writes++;
      return inner.set(key, value, options);
    },
    async getWithMetadata(key, options) {
      if (dead) throw new Error("processus interrompu");
      return inner.getWithMetadata(key, options);
    },
  };
}

/** Journal des écritures acceptées, pour reconstituer un store « restauré à T ». */
function loggingStore(inner: DecisionStore, log: { key: string; value: string; create: boolean }[]): DecisionStore {
  return {
    async set(key, value, options) {
      const result = await inner.set(key, value, options);
      if (result.modified) log.push({ key, value, create: "onlyIfNew" in options });
      return result;
    },
    getWithMetadata: (key, options) => inner.getWithMetadata(key, options),
  };
}
async function replayInto(store: DecisionStore, log: { key: string; value: string; create: boolean }[]) {
  for (const entry of log) {
    if (entry.create) { await store.set(entry.key, entry.value, { onlyIfNew: true }); continue; }
    const current = await store.getWithMetadata(entry.key, { type: "text", consistency: "strong" });
    await store.set(entry.key, entry.value, current ? { onlyIfMatch: current.etag! } : { onlyIfNew: true });
  }
}

describe.runIf(Boolean(pgBin))("Vague 3, B — sécurisation avant confirmation sur PostgreSQL local (base jetable)", () => {
  let emulator: BlobsEmulator;
  let database: Hh1Database;
  beforeAll(async () => {
    emulator = await startBlobsEmulator("atomic");
    database = await startHh1Database("hh1_secure", { drafts: [S3_DRAFT] });
  }, 480_000);
  afterAll(async () => {
    await database?.stop();
    await emulator?.stop();
  });

  type Faults = { blobs?: { budget: number; mode: Fault }; s2?: Fault; s3?: Fault; apply?: Fault };

  function world() {
    const pair = generateKeyPairSync("ed25519");
    const root = generateKeyPairSync("ed25519");
    const w = { epoch: randomUUID(), encryptionKey: randomBytes(32), signingKey: pair.privateKey, authorityKey: pair.publicKey as KeyObject,
      store: `hh1-${randomUUID()}` };
    const ring = new Hh1KeyRing(environment, root.publicKey, [rootSign("key-certificate", { version: 1, environment, epoch: w.epoch,
      keyId: "k", validFrom: "2026-01-01T00:00:00.000Z", publicKey: pair.publicKey.export({ format: "der", type: "spki" }).toString("hex"),
      encryptionKeyDigest: encryptionKeyDigest(w.encryptionKey) }, root.privateKey)]);
    const verify: Verifier = (entry) => ring.assertDecision(entry);
    const objects = new FakeObjectStore();
    const s2 = new Hh1StorageSink(objects);
    const s3 = new Hh1DatabaseSink(database.copies, environment);
    const alerts: Hh1CopyConflict[] = [];

    const engine = (options: { faults?: Faults; store?: DecisionStore; now?: string } = {}) => {
      const { faults = {} } = options;
      let store = options.store ?? emulator.store(w.store);
      if (faults.blobs) store = dyingStore(store, faults.blobs.budget, faults.blobs.mode);
      const authority = new Hh1BlobsAuthority({ environment, epoch: w.epoch, keyId: "k", encryptionKey: w.encryptionKey,
        signingKey: w.signingKey, store, now: () => options.now ?? "2026-01-31T12:00:00.000Z" });
      if (faults.s2) objects.faults.push(faults.s2);
      const copies: Hh1CopyDatabase = faults.s3 ? {
        ...database.copies,
        put: async (...args) => {
          if (faults.s3 === "before") throw new Error("base de copie injoignable");
          await database.copies.put(...args);
          throw new Error("réponse perdue");
        },
      } : database.copies;
      const inner: Hh1Projection = faults.apply ? {
        ...database.projection,
        apply: async (decision, attestationDigest) => {
          if (faults.apply === "before") throw new Error("coupure SQL");
          await database.projection.apply(decision, attestationDigest);
          throw new Error("réponse SQL perdue");
        },
      } : database.projection;
      const projection = new Hh1SecuredProjection({ epoch: w.epoch, authority, receipts: authority, projection: inner, verify,
        copies: [{ name: "S2", sink: s2 }, { name: "S3", sink: new Hh1DatabaseSink(copies, environment) }],
        onSafeMode: (c) => alerts.push(c) });
      return new Hh1Durability({ environment, epoch: w.epoch, keyId: "k", encryptionKey: w.encryptionKey,
        authorityKey: w.authorityKey, authority, receipts: authority, projection });
    };
    const reader = () => new Hh1BlobsAuthority({ environment, epoch: w.epoch, keyId: "k", encryptionKey: w.encryptionKey,
      signingKey: w.signingKey, store: emulator.store(w.store) });
    const s1 = () => new Hh1BlobsSink(emulator.store(w.store));

    /** Invariant central : toute décision qui a pris effet existe, identique, dans S1, S2 et S3. */
    async function assertCopiesBeforeEffect() {
      const applied = await database.applied();
      for (const { operationId, attestation } of applied) {
        const entry = await reader().decision(operationId);
        expect(entry, `décision de ${operationId}`).not.toBeNull();
        expect(digest(canonical(entry!))).toBe(attestation);
        const record = await s1().read(w.epoch, entry!.value.rank);
        expect(await s2.read(w.epoch, entry!.value.rank), `S2 au rang ${entry!.value.rank}`).toBe(record);
        expect(await s3.read(w.epoch, entry!.value.rank), `S3 au rang ${entry!.value.rank}`).toBe(record);
      }
      return applied;
    }
    return { w, verify, objects, s2, s3, alerts, engine, reader, s1, assertCopiesBeforeEffect };
  }

  const count = async (statement: string) => Number(await database.sql(statement));

  it("protocole complet : appliqué, copies identiques en trois lieux, continuité ok avec le témoin de projection", async () => {
    await database.reset();
    const t = world();
    for (let i = 0; i < 4; i++) expect(await t.engine().execute(issue())).toMatchObject({ outcome: "applied" });
    const applied = await t.assertCopiesBeforeEffect();
    expect(applied).toHaveLength(4);
    expect(await checkContinuity(t.w.epoch, { S1: t.s1(), S2: t.s2, S3: t.s3 }, [], t.verify, { applied }))
      .toMatchObject({ status: "ok", rank: 4 });
  }, 60_000);

  const points: { label: string; faults: Faults }[] = [
    ...Array.from({ length: 7 }, (_, budget) => (["before", "after"] as const).map((mode) =>
      ({ label: `écriture Blobs ${budget + 1}/7 ${mode === "before" ? "non partie" : "faite, réponse perdue"}`, faults: { blobs: { budget, mode } } }))).flat(),
    { label: "copie S2 non partie", faults: { s2: "before" } },
    { label: "copie S2 faite, réponse perdue", faults: { s2: "after" } },
    { label: "copie S3 non partie", faults: { s3: "before" } },
    { label: "copie S3 validée, réponse perdue", faults: { s3: "after" } },
    { label: "application SQL non partie", faults: { apply: "before" } },
    { label: "application SQL validée, réponse perdue", faults: { apply: "after" } },
  ];

  it(`interruption à chaque frontière (${points.length} points) : jamais d'effet sans copies, reprise appliquée une seule fois`, async () => {
    for (const { label, faults } of points) {
      await database.reset();
      const t = world();
      await t.engine().execute(issue()); // chaîne non vide : régime établi
      const request = issue();
      await t.engine({ faults }).execute(request).catch(() => undefined);
      await t.assertCopiesBeforeEffect();
      expect(await t.engine().execute(request), label).toMatchObject({ outcome: "applied" });
      expect(await t.engine().execute(request), label).toMatchObject({ outcome: "applied" });
      const applied = await t.assertCopiesBeforeEffect();
      expect(applied, label).toHaveLength(2);
      expect(await count("select count(*) from heritage_hh1.rights"), label).toBe(2);
      expect(await checkContinuity(t.w.epoch, { S1: t.s1(), S2: t.s2, S3: t.s3 }, [], t.verify, { applied }), label)
        .toMatchObject({ status: "ok", rank: 2 });
    }
  }, 600_000);

  it("concurrence : 8 opérations, chacune exécutée par 3 instances simultanées → 8 rangs, 8 droits, copies cohérentes", async () => {
    await database.reset();
    const t = world();
    const requests = Array.from({ length: 8 }, issue);
    const results = await Promise.allSettled(requests.flatMap((r) => [t.engine(), t.engine(), t.engine()].map((e) => e.execute(r))));
    // Une instance peut perdre une course SQL locale (réessai) ; la reprise identique conclut toujours.
    expect(results.filter((r) => r.status === "fulfilled").length).toBeGreaterThanOrEqual(8);
    for (const request of requests) expect(await t.engine().execute(request)).toMatchObject({ outcome: "applied" });
    const applied = await t.assertCopiesBeforeEffect();
    expect(applied).toHaveLength(8);
    expect(await count("select count(*) from heritage_hh1.rights")).toBe(8);
    expect(await checkContinuity(t.w.epoch, { S1: t.s1(), S2: t.s2, S3: t.s3 }, [], t.verify, { applied }))
      .toMatchObject({ status: "ok", rank: 8 });
  }, 120_000);

  it("retour en arrière de S1 (store restauré à T) : le rang réemployé heurte les copies, aucun effet, mode sûr", async () => {
    await database.reset();
    const t = world();
    const log: { key: string; value: string; create: boolean }[] = [];
    const logged = loggingStore(emulator.store(t.w.store), log);
    await t.engine({ store: logged }).execute(issue());
    await t.engine({ store: logged }).execute(issue());
    const atT = log.length;
    await t.engine({ store: logged }).execute(issue());
    expect(await count("select count(*) from heritage_hh1.operations where state='applied'")).toBe(3);
    // S1 revient à T (2 décisions), sans gel : une nouvelle décision réemploierait le rang 3.
    const restored = emulator.store(`hh1-${randomUUID()}`);
    await replayInto(restored, log.slice(0, atT));
    const late = issue();
    await expect(t.engine({ store: restored, now: "2026-02-01T09:00:00.000Z" }).execute(late)).rejects.toBeInstanceOf(Hh1CopyConflict);
    expect(t.alerts.map((a) => a.rank)).toEqual([3]);
    expect(await count("select count(*) from heritage_hh1.operations where state='applied'")).toBe(3);
    expect(await database.sql(`select state from heritage_hh1.operations where id=${sqlLiteral(late.operationId)}`)).toBe("reserved");
    // Le réconciliateur classe l'opération en échec déterministe, avec alerte : il ne l'applique jamais.
    const report = await reconcile({ pending: (limit) => database.reserved(limit),
      execute: (request) => t.engine({ store: restored, now: "2026-02-01T09:05:00.000Z" }).execute(request),
      runDeadline: new AbortController().signal, remainingMs: () => 600_000, perDecisionMs: 60_000, limit: 10 });
    expect(report.alert).toBe(true);
    expect(report.entries).toEqual([{ operationId: late.operationId, result: "failed", reason: "HH1 copy conflict at rank 3" }]);
  });

  async function fiveDecisions() {
    await database.reset();
    const t = world();
    for (let i = 0; i < 5; i++) await t.engine().execute(issue());
    const applied = await t.assertCopiesBeforeEffect();
    const cut = new Hh1CutWitness(emulator.store(`witness-${randomUUID()}`), environment);
    const head = (await checkContinuity(t.w.epoch, { S1: t.s1() }, [], t.verify)) as { rank: number; digest: string };
    expect(await cut.record(t.w.epoch, { rank: head.rank, digest: head.digest })).toBe("advanced");
    return { t, applied, cut };
  }

  /** Restauration de la base Supabase à T : S3 et métadonnées Storage (S2) reviennent ensemble (test seulement). */
  async function restoreSupabaseTo(t: ReturnType<typeof world>, rank: number) {
    await database.sql(`alter table heritage_hh1_copy.records disable trigger records_append_only;
      delete from heritage_hh1_copy.records where epoch=${sqlLiteral(t.w.epoch)} and rank > ${rank};
      alter table heritage_hh1_copy.records enable trigger records_append_only`);
    t.objects.forgetAfter((path) => path.startsWith(storagePrefix(t.w.epoch)) && Number(path.slice(-17, -5)) > rank);
  }

  it("restauration simultanée — S1 perdu ET base Supabase revenue à T : la projection prouve la perte, reconstruction refusée", async () => {
    const { t, applied } = await fiveDecisions();
    await restoreSupabaseTo(t, 3);
    const sources = { S1: new Hh1BlobsSink(emulator.store(`hh1-${randomUUID()}`)), S2: t.s2, S3: t.s3 };
    const check = await checkContinuity(t.w.epoch, sources, [], t.verify, { applied });
    expect(check.status).toBe("gap");
    expect(check.status === "gap" && check.unprovenApplied?.length).toBe(2);
    const old: Witness = { source: "ancienne coupe", rank: 1, digest: digest(canonical((await t.reader().at(1))!.value)) };
    expect(await rebuild(t.w.epoch, "S1", sources, [old], t.verify, { applied })).toMatchObject({ rebuilt: false, reason: "continuity gap" });
  });

  it("restauration simultanée — S1 perdu, base ET projection revenues à T : le témoin de coupe externe prouve la perte", async () => {
    const { t, applied, cut } = await fiveDecisions();
    await restoreSupabaseTo(t, 3);
    const sources = { S1: new Hh1BlobsSink(emulator.store(`hh1-${randomUUID()}`)), S2: t.s2, S3: t.s3 };
    const appliedAtT = applied.slice(0, 0); // projection restaurée : on ne s'appuie sur elle pour rien
    const witness = (await cut.latest(t.w.epoch))!;
    expect(witness.rank).toBe(5);
    expect(await checkContinuity(t.w.epoch, sources, [witness], t.verify, { applied: appliedAtT })).toMatchObject({ status: "gap" });
    expect(await rebuild(t.w.epoch, "S1", sources, [witness], t.verify)).toMatchObject({ rebuilt: false, reason: "continuity gap" });
    // Sans aucun témoin indépendant, la complétude n'est pas démontrable : refus aussi.
    expect(await rebuild(t.w.epoch, "S1", sources, [], t.verify)).toMatchObject({ rebuilt: false,
      reason: "completeness not demonstrable without an independent witness" });
  });

  it("base Supabase entière revenue en arrière, S1 intact : S2 et S3 reconstruits, gel, rejeu identique de la projection", async () => {
    const { t, cut } = await fiveDecisions();
    const snapshot = "select jsonb_agg(to_jsonb(r) order by id) from heritage_hh1.rights r";
    const live = await database.sql(snapshot);
    await database.reset(); // projection ET S3 perdues (même base)
    t.objects.forgetAfter((path) => path.startsWith(storagePrefix(t.w.epoch))); // métadonnées Storage de la même base
    const witness = (await cut.latest(t.w.epoch))!;
    const sources = { S1: t.s1(), S2: t.s2, S3: t.s3 };
    expect(await checkContinuity(t.w.epoch, sources, [witness], t.verify)).toMatchObject({ status: "behind", rank: 5 });
    expect(await rebuild(t.w.epoch, "S2", sources, [witness], t.verify)).toMatchObject({ rebuilt: true, written: 5 });
    expect(await rebuild(t.w.epoch, "S3", sources, [witness], t.verify)).toMatchObject({ rebuilt: true, written: 5 });
    await t.reader().freeze();
    expect(await t.engine().replay()).toBe(5);
    expect(await database.sql(snapshot)).toBe(live);
    expect(await checkContinuity(t.w.epoch, sources, [witness], t.verify, { applied: await database.applied() }))
      .toMatchObject({ status: "ok", rank: 5 });
  }, 120_000);
});
