import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startBlobsEmulator, type BlobsEmulator } from "../blobs/testing/blobs-emulator";
import type { DecisionStore } from "../blobs/write-decision";
import { Hh1BlobsAuthority } from "./hh1-authority-blobs";
import { Hh1Durability } from "./hh1-durability";
import type { Request } from "./hh1-proof";
import { applyUnresolved, decideUnresolved } from "./hh1-unresolved";
import { pgBin, sqlLiteral, startHh1Database, type Hh1Database } from "./testing/hh1-pg-harness";

// Vague 3, lot D — l'annulation est un REFUS enregistré par l'autorité, sous
// la même exclusion qu'une acceptation : vraie projection PostgreSQL (base
// jetable locale) et adaptateur Blobs sur l'émulateur.

const issue = (): Request => ({ operationId: randomUUID(), authorizationId: randomUUID(), actorId: randomUUID(),
  rightId: randomUUID(), kind: "issue", origin: "heritage_gift", provenanceRef: null, offerId: "intemporel", policyVersion: 1,
  extendUntil: null });
const replace = (rightId: string): Request => ({ ...issue(), rightId, kind: "replace", origin: null, offerId: null, policyVersion: null });

function deadStore(inner: DecisionStore): DecisionStore {
  return { set: async () => { throw new Error("processus interrompu"); }, getWithMetadata: (k, o) => inner.getWithMetadata(k, o) };
}

describe.runIf(Boolean(pgBin))("Vague 3, D — annulation sûre sur PostgreSQL local (base jetable)", () => {
  let emulator: BlobsEmulator;
  let database: Hh1Database;
  beforeAll(async () => {
    emulator = await startBlobsEmulator("atomic");
    database = await startHh1Database("hh1_unresolved");
  }, 480_000);
  afterAll(async () => {
    await database?.stop();
    await emulator?.stop();
  });

  function world() {
    const pair = generateKeyPairSync("ed25519");
    const w = { epoch: randomUUID(), encryptionKey: randomBytes(32), store: `hh1-${randomUUID()}` };
    const engine = (store: DecisionStore = emulator.store(w.store)) => {
      const authority = new Hh1BlobsAuthority({ environment: "isolated", epoch: w.epoch, keyId: "k", encryptionKey: w.encryptionKey,
        signingKey: pair.privateKey, store, now: () => "2026-01-31T12:00:00.000Z" });
      return new Hh1Durability({ environment: "isolated", epoch: w.epoch, keyId: "k", encryptionKey: w.encryptionKey,
        authorityKey: pair.publicKey, authority, receipts: authority, projection: database.projection });
    };
    const execute = (request: Request, accepted: boolean) => engine().execute(request, accepted);
    /** Demande enregistrée (réservée) dont la décision n'a jamais été prise : processus interrompu. */
    const interrupted = async (request: Request) => {
      await expect(engine(deadStore(emulator.store(w.store))).execute(request)).rejects.toThrow();
      expect(await database.sql(`select state from heritage_hh1.operations where id=${sqlLiteral(request.operationId)}`)).toBe("reserved");
    };
    return { engine, execute, interrupted };
  }
  const state = (id: string) => database.sql(`select state from heritage_hh1.operations where id=${sqlLiteral(id)}`);
  const hash = (rightId: string) => database.sql(`select coalesce(current_hash, '<aucune>') from heritage_hh1.rights where id=${sqlLiteral(rightId)}`);

  it("course annulation contre acceptation, 12 manches : une seule décision, la projection la suit, jamais les deux", async () => {
    await database.reset();
    const t = world();
    const outcomes = new Set<string>();
    for (let round = 0; round < 12; round++) {
      const request = issue();
      await t.interrupted(request);
      const [accepting, cancelling] = await Promise.allSettled([
        applyUnresolved({ action: "complete" }, request, t.execute),
        applyUnresolved({ action: "cancel", reason: "test" }, request, t.execute),
      ]);
      // Chaque passage rejoué rend la MÊME issue, quelle que soit l'action demandée.
      const final = await applyUnresolved({ action: "complete" }, request, t.execute);
      expect(await applyUnresolved({ action: "cancel", reason: "test" }, request, t.execute)).toBe(final);
      for (const settled of [accepting, cancelling]) if (settled.status === "fulfilled") expect(settled.value).toBe(final);
      expect(await state(request.operationId)).toBe(final);
      expect(Number(await database.sql(`select count(*) from heritage_hh1.rights where id=${sqlLiteral(request.rightId)}`)))
        .toBe(final === "applied" ? 1 : 0);
      outcomes.add(final);
    }
    expect([...outcomes].every((o) => o === "applied" || o === "cancelled")).toBe(true);
  }, 300_000);

  it("D-V3-1 — remboursement intégral reçu pendant l'achèvement d'un paiement confirmé, 6 manches : une seule issue, jamais de révocation", async () => {
    await database.reset();
    const t = world();
    for (let round = 0; round < 6; round++) {
      const request: Request = { ...issue(), origin: "stripe_direct", provenanceRef: randomUUID(), policyVersion: null };
      await t.interrupted(request);
      // Deux passages concurrents du réconciliateur voient deux états successifs du paiement.
      const asPaid = decideUnresolved({ request, authority: "none", payment: "confirmed", lastFailure: null, ageMs: 0 });
      const asRefunded = decideUnresolved({ request, authority: "none", payment: "refunded", lastFailure: null, ageMs: 0 });
      expect([asPaid.action, asRefunded.action]).toEqual(["complete", "cancel"]);
      await Promise.allSettled([applyUnresolved(asPaid, request, t.execute), applyUnresolved(asRefunded, request, t.execute)]);
      const final = await state(request.operationId);
      expect(["applied", "cancelled"]).toContain(final);
      // Passage suivant : la décision existe, quelle qu'elle soit ; elle est re-projetée, jamais révoquée ni remplacée.
      const later = decideUnresolved({ request, authority: final === "applied" ? "accepted" : "refused", payment: "refunded",
        lastFailure: null, ageMs: 0 });
      expect(later).toEqual({ action: "complete" });
      expect(await applyUnresolved(later, request, t.execute)).toBe(final);
      expect(await state(request.operationId)).toBe(final);
      expect(Number(await database.sql(`select count(*) from heritage_hh1.rights where id=${sqlLiteral(request.rightId)}`)))
        .toBe(final === "applied" ? 1 : 0);
    }
  }, 300_000);

  it("une décision confirmée n'est jamais remplacée : l'annulation ultérieure re-projette l'acceptation", async () => {
    await database.reset();
    const t = world();
    const request = issue();
    expect((await t.execute(request, true)).outcome).toBe("applied");
    const before = await database.sql("select jsonb_agg(to_jsonb(r) order by id) from heritage_hh1.rights r");
    expect(decideUnresolved({ request, authority: "accepted", payment: "none", lastFailure: null, ageMs: 0 })).toEqual({ action: "complete" });
    expect(await applyUnresolved({ action: "cancel", reason: "forcée" }, request, t.execute)).toBe("applied");
    expect(await database.sql("select jsonb_agg(to_jsonb(r) order by id) from heritage_hh1.rights r")).toBe(before);
  });

  it("clé : un remplacement annulé laisse l'ancienne clé valable ; un remplacement accepté n'est jamais « libéré » ensuite", async () => {
    await database.reset();
    const t = world();
    const right = issue();
    await t.execute(right, true);
    const original = await hash(right.rightId);
    // Remplacement interrompu puis annulé (refus enregistré) : la clé d'origine reste la seule valable.
    const cancelled = replace(right.rightId);
    await t.interrupted(cancelled);
    expect(await applyUnresolved({ action: "cancel", reason: "test" }, cancelled, t.execute)).toBe("cancelled");
    expect(await hash(right.rightId)).toBe(original);
    // Remplacement accepté : l'ancienne clé est consommée ; une annulation ultérieure ne la rend pas.
    const accepted = replace(right.rightId);
    expect((await t.execute(accepted, true)).outcome).toBe("applied");
    const replaced = await hash(right.rightId);
    expect(replaced).not.toBe(original);
    expect(await applyUnresolved({ action: "cancel", reason: "forcée" }, accepted, t.execute)).toBe("applied");
    expect(await hash(right.rightId)).toBe(replaced);
  });
});
