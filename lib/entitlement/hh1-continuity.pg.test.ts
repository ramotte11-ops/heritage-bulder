import { generateKeyPairSync, randomBytes, randomUUID, type KeyObject } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startBlobsEmulator, type BlobsEmulator } from "../blobs/testing/blobs-emulator";
import type { DecisionStore } from "../blobs/write-decision";
import { Hh1BlobsAuthority } from "./hh1-authority-blobs";
import { checkContinuity, rebuild, recordText } from "./hh1-continuity";
import { Hh1Durability } from "./hh1-durability";
import { encryptionKeyDigest, Hh1KeyRing, rootSign } from "./hh1-keys";
import { canonical, digest, type Decision, type Request, type Signed } from "./hh1-proof";
import { Hh1BlobsSink } from "./hh1-sinks/blobs-sink";
import { MemorySink } from "./hh1-sinks/memory-sink";
import { pgBin, startHh1Database, type Hh1Database } from "./testing/hh1-pg-harness";

// B2.4 de bout en bout — décisions réelles (adaptateur Blobs + vraie
// projection PostgreSQL, base jetable locale), double sinistre, reconstruction
// de S1 depuis les copies et l'ancrage, puis rejeu dans la base vierge.

const issue = (rightId: string = randomUUID()): Request => ({
  operationId: randomUUID(), authorizationId: randomUUID(), actorId: randomUUID(), rightId,
  kind: "issue", origin: "heritage_gift", provenanceRef: null, offerId: "intemporel", policyVersion: 1, extendUntil: null,
});
const change = (rightId: string, kind: Exclude<Request["kind"], "issue" | "redeem">, extendUntil: string | null = null): Request => ({
  ...issue(rightId), kind, origin: null, offerId: null, policyVersion: null, extendUntil,
});

describe.runIf(Boolean(pgBin))("HH1 continuity end to end on the real PostgreSQL projection (disposable database)", () => {
  let emulator: BlobsEmulator;
  let database: Hh1Database;
  const sql = (statement: string) => database.sql(statement);
  const reset = () => database.reset();
  beforeAll(async () => {
    emulator = await startBlobsEmulator("atomic");
    database = await startHh1Database("hh1_continuity");
  }, 480_000);
  afterAll(async () => {
    await database?.stop();
    await emulator?.stop();
  });

  function epoch() {
    const pair = generateKeyPairSync("ed25519");
    const world = { environment: "isolated", epoch: randomUUID(), keyId: "test-key", encryptionKey: randomBytes(32),
      signingKey: pair.privateKey, authorityKey: pair.publicKey as KeyObject, store: `hh1-${randomUUID()}` };
    const authority = (store: DecisionStore = emulator.store(world.store)) => new Hh1BlobsAuthority({
      environment: world.environment, epoch: world.epoch, keyId: world.keyId, encryptionKey: world.encryptionKey,
      signingKey: world.signingKey, store, now: () => "2026-01-31T12:00:00.000Z" });
    const engine = () => {
      const a = authority();
      return new Hh1Durability({ environment: world.environment, epoch: world.epoch, keyId: world.keyId,
        encryptionKey: world.encryptionKey, authorityKey: world.authorityKey, authority: a, receipts: a,
        projection: database.projection });
    };
    return { world, authority, engine };
  }

  it("B2.4 de bout en bout — double sinistre : Blobs ET base perdus, S1 reconstruit depuis Storage, rejeu identique", async () => {
    await reset();
    const { world, authority, engine } = epoch();
    const ringRoot = generateKeyPairSync("ed25519");
    const ring = new Hh1KeyRing("isolated", ringRoot.publicKey, [rootSign("key-certificate", { version: 1, environment: "isolated",
      epoch: world.epoch, keyId: world.keyId, validFrom: "2026-01-01T00:00:00.000Z",
      publicKey: world.authorityKey.export({ format: "der", type: "spki" }).toString("hex"),
      encryptionKeyDigest: encryptionKeyDigest(world.encryptionKey) }, ringRoot.privateKey)]);
    const request = issue();
    await engine().execute(request);
    await engine().execute(change(request.rightId, "replace"));
    await engine().execute(change(request.rightId, "extend", "2027-05-01T12:00:00.000Z"));
    for (let i = 0; i < 3; i++) await engine().execute(issue());
    const snapshot = "select jsonb_agg(to_jsonb(o) order by decided_at, id) from heritage_hh1.operations o";
    const live = await sql(snapshot);
    // Copies S2 (complète) et S3 (restaurée à T = rang 2), ancrage Stripe au rang 5.
    const s2 = new MemorySink();
    const s3 = new MemorySink();
    for (let rank = 1; rank <= 6; rank++) {
      const decision = (await authority().at(rank))!;
      const receipt = (await authority().read(`${world.epoch}/${decision.value.operationId}/${decision.value.generation}`))!;
      await s2.put(world.epoch, rank, recordText({ decision, receipt }));
      if (rank <= 2) await s3.put(world.epoch, rank, recordText({ decision, receipt }));
    }
    const stripe = { source: "stripe", rank: 5, digest: digest(canonical((await authority().at(5))!.value)) };
    // Sinistre : nouveau store Blobs vide, base détruite.
    world.store = `hh1-${randomUUID()}`;
    await reset();
    const sources = { s1: new Hh1BlobsSink(emulator.store(world.store)), s2, s3 };
    const assertDecision = (entry: Signed<Decision>) => ring.assertDecision(entry);
    expect(await checkContinuity(world.epoch, sources, [stripe], assertDecision)).toMatchObject({ status: "behind", rank: 6 });
    expect(await rebuild(world.epoch, "s1", sources, [stripe], assertDecision)).toMatchObject({ rebuilt: true, written: 6 });
    // La tête reconstruite est gelée : rejeu direct, deux fois, identique à l'état vivant.
    expect(await engine().replay()).toBe(6);
    expect(await sql(snapshot)).toBe(live);
    expect(await engine().replay()).toBe(6);
    expect(await sql(snapshot)).toBe(live);
    // Une opération déjà décidée est retrouvée par la chaîne reconstruite, sans nouvelle décision.
    expect(await engine().execute(request)).toEqual({ outcome: "applied" });
  }, 120_000);
});
