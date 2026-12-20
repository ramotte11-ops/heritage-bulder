import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startBlobsEmulator, type BlobsEmulator, type EmulatedStoreOptions } from "../blobs/testing/blobs-emulator";
import type { DecisionStore } from "../blobs/write-decision";
import { Hh1BlobsAuthority } from "./hh1-authority-blobs";
import { Hh1Durability } from "./hh1-durability";
import type { Request } from "./hh1-proof";
import { reconcile } from "./hh1-reconcile";
import { pgBin, startHh1Database, type Hh1Database } from "./testing/hh1-pg-harness";

// CR-7.2 — le réconciliateur rejoue les opérations réservées contre la VRAIE
// projection PostgreSQL (base jetable locale) et l'adaptateur Blobs : passages
// concurrents et rejoués sans aucun effet double.

const issue = (): Request => ({ operationId: randomUUID(), authorizationId: randomUUID(), actorId: randomUUID(),
  rightId: randomUUID(), kind: "issue", origin: "heritage_gift", provenanceRef: null, offerId: "intemporel", policyVersion: 1,
  extendUntil: null });

function dyingStore(inner: DecisionStore, budget: number): DecisionStore {
  let writes = 0;
  let dead = false;
  return {
    async set(key, value, options) {
      if (dead || writes === budget) { dead = true; throw new Error("processus interrompu"); }
      writes++;
      return inner.set(key, value, options);
    },
    async getWithMetadata(key, options) {
      if (dead) throw new Error("processus interrompu");
      return inner.getWithMetadata(key, options);
    },
  };
}

describe.runIf(Boolean(pgBin))("HH1 reconciler on the real PostgreSQL projection (disposable database)", () => {
  let emulator: BlobsEmulator;
  let database: Hh1Database;
  beforeAll(async () => {
    emulator = await startBlobsEmulator("atomic");
    database = await startHh1Database("hh1_reconcile");
  }, 480_000);
  afterAll(async () => {
    await database?.stop();
    await emulator?.stop();
  });

  function epoch() {
    const pair = generateKeyPairSync("ed25519");
    const w = { epoch: randomUUID(), encryptionKey: randomBytes(32), store: `hh1-${randomUUID()}` };
    const engine = (store: DecisionStore, deadline?: AbortSignal) => {
      const authority = new Hh1BlobsAuthority({ environment: "isolated", epoch: w.epoch, keyId: "k", encryptionKey: w.encryptionKey,
        signingKey: pair.privateKey, store, deadline, now: () => "2026-01-31T12:00:00.000Z" });
      return new Hh1Durability({ environment: "isolated", epoch: w.epoch, keyId: "k", encryptionKey: w.encryptionKey,
        authorityKey: pair.publicKey, authority, receipts: authority, projection: database.projection });
    };
    const run = (storeOptions: EmulatedStoreOptions = {}, remaining = 13 * 60_000) => reconcile({
      pending: (limit) => database.reserved(limit),
      execute: (request, deadline) => engine(emulator.store(w.store, storeOptions), deadline).execute(request),
      runDeadline: new AbortController().signal, remainingMs: () => remaining, perDecisionMs: 60_000, limit: 100 });
    return { w, engine, run };
  }

  it("CR-7.2 — passages concurrents puis rejoués : chaque opération appliquée exactement une fois", async () => {
    await database.reset();
    const { w, engine, run } = epoch();
    // Sept opérations interrompues à chaque frontière d'écriture : toutes restent réservées.
    const requests = Array.from({ length: 7 }, issue);
    for (const [budget, request] of requests.entries()) {
      await expect(engine(dyingStore(emulator.store(w.store), budget)).execute(request)).rejects.toThrow();
    }
    expect(await database.sql("select count(*) from heritage_hh1.operations where state='reserved'")).toBe("7");
    // Deux passages simultanés (chevauchement), puis les réessais de la plateforme à 1 et 2 min.
    const [first, second] = await Promise.all([run(), run()]);
    const third = await run();
    const fourth = await run();
    for (const report of [first, second]) {
      expect(report.alert).toBe(false);
      for (const entry of report.entries) expect(["applied", "unresolved"]).toContain(entry.result);
    }
    expect([third, fourth].map((r) => r.entries.length)).toEqual([0, 0]);
    expect(await database.sql("select count(*) from heritage_hh1.operations where state='applied'")).toBe("7");
    expect(await database.sql("select count(*) from heritage_hh1.rights")).toBe("7");
    // Chaque opération est à un seul rang de la chaîne.
    const authority = new Hh1BlobsAuthority({ environment: "isolated", epoch: w.epoch, keyId: "k", encryptionKey: w.encryptionKey,
      signingKey: generateKeyPairSync("ed25519").privateKey, store: emulator.store(w.store) });
    const ranks = new Set<number>();
    for (const request of requests) ranks.add((await authority.decision(request.operationId))!.value.rank);
    expect(ranks.size).toBe(7);
  }, 120_000);

  it("stockage injoignable : tout reste en attente (unresolved), rien n'est refusé ni projeté ; le passage suivant conclut", async () => {
    await database.reset();
    const { w, engine, run } = epoch();
    const request = issue();
    await expect(engine(dyingStore(emulator.store(w.store), 2)).execute(request)).rejects.toThrow();
    const faults = Array.from({ length: 40 }, () => ({ kind: "reset" as const, method: "GET" as const }));
    const broken = await run({ faults });
    expect(broken.entries).toEqual([{ operationId: request.operationId, result: "unresolved" }]);
    expect(broken.alert).toBe(false);
    expect(await database.sql("select state from heritage_hh1.operations")).toBe("reserved");
    expect((await run()).entries).toEqual([{ operationId: request.operationId, result: "applied" }]);
  });

  it("budget insuffisant : aucune décision commencée, l'opération attend le passage suivant", async () => {
    await database.reset();
    const { w, engine, run } = epoch();
    await expect(engine(dyingStore(emulator.store(w.store), 0)).execute(issue())).rejects.toThrow();
    expect(await run({}, 30_000)).toEqual({ entries: [], stopped: "budget", alert: false });
    expect(await database.sql("select state from heritage_hh1.operations")).toBe("reserved");
    expect((await run()).entries[0].result).toBe("applied");
  });
});
