import { generateKeyPairSync, randomBytes, randomUUID, type KeyObject } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startBlobsEmulator, type BlobsEmulator } from "../blobs/testing/blobs-emulator";
import type { DecisionStore } from "../blobs/write-decision";
import { hashActivationKey, parseActivationKey } from "./activation-key";
import { Hh1BlobsAuthority } from "./hh1-authority-blobs";
import { Hh1Durability, type Hh1Projection } from "./hh1-durability";
import { pgBin, sqlLiteral, startHh1Database, type Hh1Database } from "./testing/hh1-pg-harness";
import { encryptionKeyDigest, Hh1KeyRing, rootSign } from "./hh1-keys";
import { canonical, digest, type Request } from "./hh1-proof";

// B2.3 / exigence 3 — Hh1Durability, INCHANGÉ, avec l'adaptateur Blobs comme
// autorité et reçus, et la VRAIE projection PostgreSQL (reserve, advance,
// project) sur une base jetable locale. Mêmes scénarios que
// hh1-durability.test.ts (fixture T1), plus un balayage d'interruptions et
// une course réserve / avance / projection. Aucune base distante : la base
// est créée puis détruite par le test, comme pour la suite existante.
// Activé seulement avec HH1_TEST_PG_BIN (binaires PostgreSQL locaux).

const right = () => randomUUID();
const issue = (rightId: string = right()): Request => ({
  operationId: randomUUID(), authorizationId: randomUUID(), actorId: randomUUID(), rightId,
  kind: "issue", origin: "heritage_gift", provenanceRef: null, offerId: "intemporel", policyVersion: 1, extendUntil: null,
});
const change = (rightId: string, kind: Exclude<Request["kind"], "issue" | "redeem">, extendUntil: string | null = null): Request => ({
  ...issue(rightId), kind, origin: null, offerId: null, policyVersion: null, extendUntil,
});

/** Store qui meurt après `budget` écritures (la suivante part ou non), puis lève jusqu'à la fin. */
function dyingStore(inner: DecisionStore, budget: number, mode: "before" | "after") {
  let writes = 0;
  let dead = false;
  const store: DecisionStore = {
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
  return { store, died: () => dead, writes: () => writes };
}

describe.runIf(Boolean(pgBin))("HH1 Blobs authority with the real PostgreSQL projection (disposable database)", () => {
  let emulator: BlobsEmulator;
  let database: Hh1Database;
  let projection: Hh1Projection;
  const sql = (statement: string) => database.sql(statement);
  const reset = () => database.reset();

  beforeAll(async () => {
    emulator = await startBlobsEmulator("atomic");
    database = await startHh1Database("hh1_blobs");
    projection = database.projection;
  }, 480_000);

  afterAll(async () => {
    await database?.stop();
    await emulator?.stop();
  });

  /** Une époque Blobs : clés éphémères, store isolé, horloge pilotable. */
  function epoch() {
    const pair = generateKeyPairSync("ed25519");
    const world = { environment: "isolated", epoch: randomUUID(), keyId: "test-key", encryptionKey: randomBytes(32),
      signingKey: pair.privateKey, authorityKey: pair.publicKey as KeyObject, store: `hh1-${randomUUID()}`,
      now: "2026-01-31T12:00:00.000Z" };
    const authority = (store: DecisionStore = emulator.store(world.store)) => new Hh1BlobsAuthority({
      environment: world.environment, epoch: world.epoch, keyId: world.keyId, encryptionKey: world.encryptionKey,
      signingKey: world.signingKey, store, now: () => world.now });
    const engine = (store?: DecisionStore, adapter: Hh1Projection = projection) => {
      const a = authority(store);
      return new Hh1Durability({ environment: world.environment, epoch: world.epoch, keyId: world.keyId,
        encryptionKey: world.encryptionKey, authorityKey: world.authorityKey, authority: a, receipts: a, projection: adapter });
    };
    return { world, authority, engine };
  }
  const id = (request: Request) => sqlLiteral(request.rightId);

  it("protocole complet : clé délivrée une fois, double effet refusé, rejeu identique deux fois après suppression réelle de la base", async () => {
    await reset();
    const { world, authority, engine } = epoch();
    // CR-5.1 : la clé de vérification vient du trousseau certifié par la racine.
    const root = generateKeyPairSync("ed25519");
    const ring = new Hh1KeyRing("isolated", root.publicKey, [rootSign("key-certificate", { version: 1, environment: "isolated",
      epoch: world.epoch, keyId: world.keyId, validFrom: "2026-01-01T00:00:00.000Z",
      publicKey: world.authorityKey.export({ format: "der", type: "spki" }).toString("hex"),
      encryptionKeyDigest: encryptionKeyDigest(world.encryptionKey) }, root.privateKey)]);
    world.authorityKey = ring.epoch(world.epoch).authorityKey;
    const service = engine();
    const request = issue();
    const first = await service.execute(request);
    expect(first.outcome).toBe("applied");
    const parsed = parseActivationKey(first.rawKey ?? "");
    if (!parsed.ok) throw new Error("Invalid delivered test key");
    expect(await sql(`select current_hash from heritage_hh1.rights where id=${id(request)}`)).toBe(hashActivationKey(parsed.key));
    expect(await engine().execute(request)).toEqual({ outcome: "applied" });
    await expect(engine().execute({ ...request, actorId: randomUUID() })).rejects.toThrow("parameters changed");
    expect((await engine().execute(change(request.rightId, "replace"))).outcome).toBe("applied");
    await engine().execute(change(request.rightId, "extend", "2027-05-01T12:00:00.000Z"));
    await engine().execute(change(request.rightId, "revoke"));
    expect(await sql(`select state||':'||revision||':'||expires_at::date from heritage_hh1.rights where id=${id(request)}`))
      .toBe("revoked:4:2027-05-01");
    const snapshots = "select jsonb_agg(to_jsonb(o) order by decided_at, id) from heritage_hh1.operations o";
    const before = await sql(snapshots);
    await reset();
    expect(await sql("select count(*) from heritage_hh1.operations")).toBe("0");
    await expect(engine().replay()).rejects.toThrow("Invalid HH1 recovery head");
    await authority().freeze();
    expect(await engine().replay()).toBe(4);
    expect(await sql(snapshots)).toBe(before);
    expect(await engine().replay()).toBe(4);
    expect(await sql(snapshots)).toBe(before);
    for (let rank = 1; rank <= 4; rank++) expect(ring.assertDecision((await authority().at(rank))!).rank).toBe(rank);
  }, 120_000);

  it("origines distinctes, expiration refusée, annulation par génération 2, puis rejeu", async () => {
    await reset();
    const { world, authority, engine } = epoch();
    const origins = ["stripe_direct", "paid_gift", "heritage_gift", "professional", "administrative"] as const;
    for (const origin of origins) {
      const request: Request = { ...issue(), origin,
        provenanceRef: ["stripe_direct", "paid_gift", "professional"].includes(origin) ? randomUUID() : null,
        policyVersion: ["stripe_direct", "administrative"].includes(origin) ? null : 1 };
      expect((await engine().execute(request)).outcome).toBe("applied");
    }
    expect(await sql(`select string_agg(origin||':'||coalesce(expires_at::date::text,'-'),',' order by origin) from heritage_hh1.rights`))
      .toBe("administrative:-,heritage_gift:2027-01-31,paid_gift:2028-01-31,professional:2028-01-31,stripe_direct:-");
    await sql("insert into heritage_hh1.policies values ('heritage_gift',2,18)");
    const newer: Request = { ...issue(), policyVersion: 2 };
    await engine().execute(newer);
    world.now = "2027-07-31T12:00:00.000Z";
    const expired = change(newer.rightId, "replace");
    await expect(engine().execute(expired)).rejects.toThrow("replacement expired");
    expect(await engine().execute(expired, false, 2)).toEqual({ outcome: "cancelled" });
    expect(await sql(`select state||':'||authority_generation from heritage_hh1.operations where id=${sqlLiteral(expired.operationId)}`))
      .toBe("cancelled:2");
    await reset();
    await authority().freeze();
    expect(await engine().replay()).toBe(7);
    expect(await sql(`select expires_at::date from heritage_hh1.rights where id=${id(newer)}`)).toBe("2027-07-31");
  }, 120_000);

  it("exigence 4 — interruption à chaque écriture d'execute (deux variantes) : appliqué exactement une fois", async () => {
    await reset();
    const { world, engine } = epoch();
    // Nombre d'écritures Blobs d'un execute complet.
    let total = 0;
    {
      const inner = emulator.store(world.store);
      const counting: DecisionStore = { set: (k, v, o) => { total++; return inner.set(k, v, o); },
        getWithMetadata: (k, o) => inner.getWithMetadata(k, o) };
      expect((await engine(counting).execute(issue())).outcome).toBe("applied");
    }
    expect(total).toBe(7);
    const requests: Request[] = [];
    for (const mode of ["before", "after"] as const) {
      for (let budget = 0; budget < total; budget++) {
        const request = issue();
        requests.push(request);
        const dying = dyingStore(emulator.store(world.store), budget, mode);
        const outcome = await engine(dying.store).execute(request).catch((error: Error) => error);
        expect(dying.died(), `écriture ${budget}`).toBe(true);
        if (outcome instanceof Error) {
          // Une interruption n'est jamais un refus : issue inconnue ou coupure, l'opération reste réservée.
          expect(outcome.message).toMatch(/unresolved|interrompu/);
          expect(await sql(`select state from heritage_hh1.operations where id=${sqlLiteral(request.operationId)}`)).toBe("reserved");
        }
        expect((await engine().execute(request)).outcome).toBe("applied");
        expect((await engine().execute(request)).outcome).toBe("applied");
      }
    }
    expect(await sql("select count(*) from heritage_hh1.rights")).toBe(String(1 + requests.length));
    expect(await sql("select count(*) from heritage_hh1.operations where state='applied'")).toBe(String(1 + requests.length));
  }, 120_000);

  it("interruptions de part et d'autre du commit SQL, puis reçu perdu : le rejeu refuse sans rien projeter", async () => {
    await reset();
    const { world, authority, engine } = epoch();
    const before = issue();
    await expect(engine(undefined, { ...projection, apply: async () => { throw new Error("before SQL"); } }).execute(before))
      .rejects.toThrow("before SQL");
    const after = issue();
    await expect(engine(undefined, { ...projection, apply: async (...args) => {
      await projection.apply(...args);
      throw new Error("after SQL");
    } }).execute(after)).rejects.toThrow("after SQL");
    expect(await engine().execute(before)).toEqual({ outcome: "applied" });
    expect(await engine().execute(after)).toEqual({ outcome: "applied" });
    expect(await sql("select count(*) from heritage_hh1.rights")).toBe("2");
    // Perte réelle d'un reçu (simulée côté stockage, jamais par l'adaptateur) : rejeu refusé.
    const lost = (await authority().at(1))!.value;
    await emulator.store(world.store).delete(`hh1/${world.epoch}/receipt/${lost.operationId}/${lost.generation}`);
    await reset();
    await authority().freeze();
    await expect(engine().replay()).rejects.toThrow("receipt missing");
    expect(await sql("select count(*) from heritage_hh1.rights")).toBe("0");
  }, 120_000);

  it("exigence 3 — course génération 1 contre génération 2 : autorité et projection concordent, 12 manches", async () => {
    await reset();
    const { world, authority, engine } = epoch();
    for (let round = 0; round < 12; round++) {
      const request = issue();
      // Génération 1 admise et son reçu écrit, puis interruption avant l'intention de confirmation.
      const dying = dyingStore(emulator.store(world.store), 3, "before");
      await expect(engine(dying.store).execute(request)).rejects.toThrow();
      const [retry, cancel] = await Promise.allSettled([engine().execute(request), engine().execute(request, false, 2)]);
      const decision = await authority().decision(request.operationId);
      expect(decision, `manche ${round}`).not.toBeNull();
      const expected = decision!.value.accepted ? "applied" : "cancelled";
      // Chaque appel qui aboutit rend l'issue de LA décision ; un perdant ne peut que lever.
      for (const result of [retry, cancel]) {
        if (result.status === "fulfilled") expect(result.value.outcome).toBe(expected);
        else expect(String(result.reason)).toMatch(/stale|HH1/);
      }
      // Un nouvel appel converge, et la projection porte exactement la décision de l'autorité.
      expect((await engine().execute(request)).outcome).toBe(expected);
      expect(await sql(`select state||':'||authority_generation||':'||proof_digest from heritage_hh1.operations
        where id=${sqlLiteral(request.operationId)}`)).toBe(`${expected}:${decision!.value.generation}:${digest(canonical(decision!))}`);
    }
    const snapshot = "select jsonb_agg(to_jsonb(o) order by decided_at, id) from heritage_hh1.operations o";
    const live = await sql(snapshot);
    await reset();
    await authority().freeze();
    expect(await engine().replay()).toBe(12);
    expect(await sql(snapshot)).toBe(live);
  }, 120_000);

});
