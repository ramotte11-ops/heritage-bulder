import { generateKeyPairSync, randomBytes, randomUUID, type KeyObject } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startBlobsEmulator, type BlobsEmulator } from "../blobs/testing/blobs-emulator";
import type { DecisionStore } from "../blobs/write-decision";
import { Hh1AuthorityUnresolved, Hh1BlobsAuthority } from "./hh1-authority-blobs";
import { encryptionKeyDigest, Hh1KeyRing, rootSign } from "./hh1-keys";
import {
  canonical, digest, sealCandidate, verifySigned, type Candidate, type Decision, type Header, type Request, type Signed,
} from "./hh1-proof";

// B2.3 — adaptateur Blobs sur le banc local (vrai client @netlify/blobs,
// émulateur atomique). Les scénarios du protocole complet avec la vraie
// projection PostgreSQL sont dans hh1-authority-blobs.pg.test.ts.

const environment = "isolated";
let emulator: BlobsEmulator;
beforeAll(async () => { emulator = await startBlobsEmulator("atomic"); });
afterAll(async () => { await emulator.stop(); });

type World = { epoch: string; keyId: string; encryptionKey: Buffer; signingKey: KeyObject; publicKey: KeyObject; store: string };
function world(): World {
  const pair = generateKeyPairSync("ed25519");
  return { epoch: randomUUID(), keyId: "test-key", encryptionKey: randomBytes(32), signingKey: pair.privateKey,
    publicKey: pair.publicKey, store: `hh1-${randomUUID()}` };
}
/** Vague 3 : toute la suite tourne dans les deux modes d'écriture (relecture systématique, puis trustAck). */
let trustAckMode = false;
function authority(w: World, store: DecisionStore = emulator.store(w.store), extra: { deadline?: AbortSignal } = {}) {
  return new Hh1BlobsAuthority({ environment, epoch: w.epoch, keyId: w.keyId, encryptionKey: w.encryptionKey,
    signingKey: w.signingKey, store, now: () => "2026-02-01T12:00:00.000Z", trustAck: trustAckMode, ...extra });
}

const issue = (): Request => ({
  operationId: randomUUID(), authorizationId: randomUUID(), actorId: randomUUID(), rightId: randomUUID(),
  kind: "issue", origin: "heritage_gift", provenanceRef: null, offerId: "intemporel", policyVersion: 1, extendUntil: null,
});
const candidateOf = (request: Request): Candidate => ({ request, priorHash: null, priorExpiry: null, priorRevision: 0,
  priorOrigin: null, nextHash: "a".repeat(64), months: 12 });
const headerOf = (w: World, request: Request, generation = 1): Header => ({ version: 1, environment, epoch: w.epoch,
  operationId: request.operationId, generation, keyId: w.keyId, parametersDigest: digest(canonical(request)) });

/** Le chemin de Hh1Durability.execute côté autorité : admission, reçu, relecture, confirmation. */
async function decide(a: Hh1BlobsAuthority, w: World, request: Request, generation = 1, accepted = true) {
  const header = headerOf(w, request, generation);
  const candidate = candidateOf(request);
  const terminal = await a.admit(header, request.authorizationId);
  if (terminal) return terminal;
  const reference = `${w.epoch}/${request.operationId}/${generation}`;
  await a.create(reference, sealCandidate(header, candidate, w.encryptionKey));
  const stored = await a.read(reference);
  return a.confirm(header, digest(stored!), candidate, accepted);
}

/** Vérification indépendante de la chaîne, à la manière de Hh1Durability.replay(). */
async function verifyChain(a: Hh1BlobsAuthority, w: World) {
  const head = verifySigned("head", await a.head(randomUUID()), w.publicKey);
  const operations = new Set<string>();
  let previous: string | null = null;
  for (let rank = 1; rank <= head.rank; rank++) {
    const entry = await a.at(rank);
    expect(entry, `rang ${rank}`).not.toBeNull();
    const decision = verifySigned("decision", entry!, w.publicKey);
    expect(decision.rank).toBe(rank);
    expect(decision.previous).toBe(previous);
    expect(operations.has(decision.operationId), `opération en double au rang ${rank}`).toBe(false);
    operations.add(decision.operationId);
    previous = digest(canonical(entry!.value));
  }
  expect(await a.at(head.rank + 1)).toBeNull();
  expect(head.digest).toBe(previous);
  return { rank: head.rank, operations };
}

describe.each([false, true])("mode trustAck=%s", (trustAck) => {
beforeAll(() => { trustAckMode = trustAck; });

describe("Vague 3 — cache des clés immuables : jamais une absence, jamais op/ ni head", () => {
  const counting = (inner: DecisionStore) => {
    const reads: string[] = [];
    const store: DecisionStore = {
      set: (key, value, options) => inner.set(key, value, options),
      getWithMetadata: (key, options) => { reads.push(key); return inner.getWithMetadata(key, options); },
    };
    return { store, reads };
  };

  it("une absence lue n'est pas retenue : la décision prise ensuite par une autre instance est vue", async () => {
    const w = world();
    const request = issue();
    const watcher = authority(w);
    expect(await watcher.decision(request.operationId)).toBeNull();
    const decided = await decide(authority(w), w, request);
    expect(await watcher.decision(request.operationId)).toEqual(decided);
  });

  it("la tête et l'état d'opération, remplacés par CAS, sont relus à chaque fois", async () => {
    const w = world();
    const watcher = authority(w);
    await decide(authority(w), w, issue());
    expect(verifySigned("head", await watcher.head(randomUUID()), w.publicKey).rank).toBe(1);
    await decide(authority(w), w, issue());
    expect(verifySigned("head", await watcher.head(randomUUID()), w.publicKey).rank).toBe(2);
  });

  it("une valeur immuable établie n'est plus relue ; une clé mutable l'est toujours", async () => {
    const w = world();
    const request = issue();
    await decide(authority(w), w, request);
    const { store, reads } = counting(emulator.store(w.store));
    const a = authority(w, store);
    const reference = `${w.epoch}/${request.operationId}/1`;
    const first = await a.read(reference);
    expect(await a.read(reference)).toBe(first);
    expect(reads.filter((key) => key.includes("/receipt/"))).toHaveLength(1);
    await a.decision(request.operationId);
    await a.decision(request.operationId);
    expect(reads.filter((key) => key.endsWith(`/op/${request.operationId}`))).toHaveLength(2);
  });
});

describe("CR-3.2 / CR-3.3 — concurrence", () => {
  it("20 opérations distinctes confirmées en parallèle par 20 instances : rangs 1..20, sans trou ni doublon", async () => {
    const w = world();
    const requests = Array.from({ length: 20 }, issue);
    const decisions = await Promise.all(requests.map((r) => decide(authority(w), w, r)));
    expect(new Set(decisions.map((d) => d.value.rank))).toEqual(new Set(Array.from({ length: 20 }, (_, i) => i + 1)));
    const { rank, operations } = await verifyChain(authority(w), w);
    expect(rank).toBe(20);
    expect(operations).toEqual(new Set(requests.map((r) => r.operationId)));
  }, 60_000);

  it("20 confirmations concurrentes de la MÊME opération : une seule décision, un seul rang, octets identiques", async () => {
    const w = world();
    const request = issue();
    const header = headerOf(w, request);
    const candidate = candidateOf(request);
    await authority(w).admit(header, request.authorizationId);
    const reference = `${w.epoch}/${request.operationId}/1`;
    await authority(w).create(reference, sealCandidate(header, candidate, w.encryptionKey));
    const stored = (await authority(w).read(reference))!;
    const results = await Promise.all(Array.from({ length: 20 }, () =>
      authority(w).confirm(header, digest(stored), candidate, true)));
    expect(new Set(results.map((r) => canonical(r)))).toHaveProperty("size", 1);
    expect((await verifyChain(authority(w), w)).rank).toBe(1);
  }, 60_000);

  it("rejeu concurrent d'opérations déjà décidées : aucune double attribution", async () => {
    const w = world();
    const requests = Array.from({ length: 5 }, issue);
    const first = await Promise.all(requests.map((r) => decide(authority(w), w, r)));
    const again = await Promise.all([...requests, ...requests].map((r) => decide(authority(w), w, r)));
    for (const [i, d] of again.entries()) expect(canonical(d)).toBe(canonical(first[i % 5]));
    expect((await verifyChain(authority(w), w)).rank).toBe(5);
  });
});

describe("Exigence 2 — une décision confirmée est préservée", () => {
  it("une confirmation ultérieure avec un autre verdict ou une autre génération rend la décision existante", async () => {
    const w = world();
    const request = issue();
    const decided = await decide(authority(w), w, request, 1, true);
    const header = headerOf(w, request);
    expect(canonical(await authority(w).confirm(header, "f".repeat(64), candidateOf(request), false))).toBe(canonical(decided));
    expect(canonical(await authority(w).admit(headerOf(w, request, 2), request.authorizationId))).toBe(canonical(decided));
    expect(canonical((await authority(w).decision(request.operationId))!)).toBe(canonical(decided));
  });

  it("course admission g+1 contre confirmation g, 30 manches : jamais de décision g après une admission g+1 acceptée", async () => {
    for (let round = 0; round < 30; round++) {
      const w = world();
      const request = issue();
      const header = headerOf(w, request);
      const candidate = candidateOf(request);
      await authority(w).admit(header, request.authorizationId);
      const reference = `${w.epoch}/${request.operationId}/1`;
      await authority(w).create(reference, sealCandidate(header, candidate, w.encryptionKey));
      const stored = (await authority(w).read(reference))!;
      const [confirmation, admission] = await Promise.allSettled([
        authority(w).confirm(header, digest(stored), candidate, true),
        authority(w).admit(headerOf(w, request, 2), request.authorizationId),
      ]);
      if (admission.status === "fulfilled" && admission.value === null) {
        // L'admission g+1 a gagné : la confirmation g est périmée, aucune décision n'existe.
        expect(confirmation).toMatchObject({ status: "rejected", reason: { message: "HH1 stale confirmation" } });
        expect(await authority(w).decision(request.operationId)).toBeNull();
      } else {
        // La confirmation g a gagné : l'admission rend la décision terminale.
        expect(confirmation.status).toBe("fulfilled");
        const decided = (confirmation as PromiseFulfilledResult<Signed<Decision>>).value;
        expect(decided.value.generation).toBe(1);
        expect(canonical((admission as PromiseFulfilledResult<Signed<Decision> | null>).value!)).toBe(canonical(decided));
      }
    }
  }, 60_000);

  it("admission : génération sautée, paramètres changés, autorisation réutilisée par une autre opération → refus", async () => {
    const w = world();
    const request = issue();
    await expect(authority(w).admit(headerOf(w, request, 2), request.authorizationId)).rejects.toThrow("stale generation");
    await authority(w).admit(headerOf(w, request), request.authorizationId);
    await expect(authority(w).admit({ ...headerOf(w, request), parametersDigest: "0".repeat(64) }, request.authorizationId))
      .rejects.toThrow("stale generation");
    await expect(authority(w).admit(headerOf(w, request, 3), request.authorizationId)).rejects.toThrow("stale generation");
    const other = { ...issue(), authorizationId: request.authorizationId };
    await expect(authority(w).admit(headerOf(w, other), other.authorizationId)).rejects.toThrow("stale generation or scope");
    await expect(authority(w).admit({ ...headerOf(w, issue()), keyId: "autre-cle" }, randomUUID())).rejects.toThrow("scope");
  });

  it("confirmation sans reçu, reçu falsifié ou candidat différent → refus, aucune décision", async () => {
    const w = world();
    const request = issue();
    const header = headerOf(w, request);
    await authority(w).admit(header, request.authorizationId);
    await expect(authority(w).confirm(header, "e".repeat(64), candidateOf(request), true)).rejects.toThrow("Invalid HH1 confirmation");
    const reference = `${w.epoch}/${request.operationId}/1`;
    await authority(w).create(reference, sealCandidate(header, candidateOf(request), w.encryptionKey));
    const stored = (await authority(w).read(reference))!;
    await expect(authority(w).confirm(header, digest(stored), { ...candidateOf(request), months: 24 }, true))
      .rejects.toThrow("Invalid HH1 confirmation");
    expect(await authority(w).decision(request.operationId)).toBeNull();
  });
});

/** Store qui « meurt » après `budget` écritures : l'écriture suivante part (after) ou non (before), puis tout lève. */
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
  return { store, died: () => dead };
}

describe("Exigence 4 / CR-3.4 — interruption à chaque frontière d'écriture et de confirmation", () => {
  /** Nombre d'écritures d'une décision complète, chaîne non vide et tête à jour. */
  async function writesOfOneDecision(w: World): Promise<number> {
    let count = 0;
    const inner = emulator.store(w.store);
    const counting: DecisionStore = {
      set: (key, value, options) => { count++; return inner.set(key, value, options); },
      getWithMetadata: (key, options) => inner.getWithMetadata(key, options),
    };
    await decide(authority(w, counting), w, issue());
    return count;
  }

  for (const mode of ["before", "after"] as const) {
    it(`balayage exhaustif, écriture ${mode === "before" ? "non partie" : "faite puis réponse perdue"} : la reprise converge`, async () => {
      const w = world();
      // Décisions antérieures : la chaîne a un prédécesseur et la tête est à jour.
      for (let i = 0; i < 2; i++) await decide(authority(w), w, issue());
      const total = await writesOfOneDecision(w);
      // Admission (portée, état), reçu, intention, rang, index, tête.
      expect(total).toBe(7);
      for (let budget = 0; budget < total; budget++) {
        const request = issue();
        const dying = dyingStore(emulator.store(w.store), budget, mode);
        try { await decide(authority(w, dying.store), w, request); } catch (error) {
          // Une interruption n'est jamais un refus : uniquement une issue inconnue ou une coupure.
          expect(String(error), `écriture ${budget}`).toMatch(/unresolved|interrompu/);
        }
        expect(dying.died(), `écriture ${budget}`).toBe(true);
        const recovered = await decide(authority(w), w, request);
        expect(recovered.value.operationId).toBe(request.operationId);
        // Une deuxième reprise rend exactement la même décision (aucune double attribution).
        expect(canonical(await decide(authority(w), w, request))).toBe(canonical(recovered));
        // La tête s'est réparée : la décision suivante coûte de nouveau exactement `total` écritures.
        expect(await writesOfOneDecision(w), `écriture ${budget}`).toBe(total);
      }
      const { rank } = await verifyChain(authority(w), w);
      expect(rank).toBe(3 + 2 * total);
    });
  }

  it("ordre tête puis index : une reprise concurrente intercalée ne crée jamais de second rang", async () => {
    const w = world();
    await decide(authority(w), w, issue());
    const request = issue();
    // Instance A : interrompue juste après l'écriture du rang, avant l'index `done` (écriture n° 5).
    const crashed = dyingStore(emulator.store(w.store), 5, "before");
    await expect(decide(authority(w, crashed.store), w, request)).rejects.toThrow();
    // Instance B reprend ; au moment où elle lit l'index, l'instance C termine la même reprise
    // (index écrit, tête avancée au-delà du rang). B ne doit pas réclamer un nouveau rang.
    const inner = emulator.store(w.store);
    let injected = false;
    const racing: DecisionStore = {
      set: (key, value, options) => inner.set(key, value, options),
      async getWithMetadata(key, options) {
        const result = await inner.getWithMetadata(key, options);
        if (!injected && key.endsWith(`/done/${request.operationId}`)) {
          injected = true;
          await authority(w).decision(request.operationId);
        }
        return result;
      },
    };
    const resumed = await authority(w, racing).decision(request.operationId);
    expect(injected).toBe(true);
    expect(resumed!.value.rank).toBe(2);
    const { rank, operations } = await verifyChain(authority(w), w);
    expect(rank).toBe(2);
    expect(operations.size).toBe(2);
  });

  it("réponses perdues à chaque écriture (sans arrêt) : décisions correctes, chaîne intacte", async () => {
    const w = world();
    const lossy = emulator.store(w.store, { loseEveryWriteResponse: true });
    for (let i = 0; i < 4; i++) await decide(authority(w, lossy), w, issue());
    expect((await verifyChain(authority(w), w)).rank).toBe(4);
  });

  it("issue réseau inconnue : Hh1AuthorityUnresolved, jamais un refus ; la reprise tranche", async () => {
    const w = world();
    const request = issue();
    const faults = Array.from({ length: 12 }, () => ({ kind: "reset" as const, method: "GET" as const }));
    const broken = emulator.store(w.store, { loseEveryWriteResponse: true, faults });
    await expect(decide(authority(w, broken), w, request)).rejects.toThrow();
    const decided = await decide(authority(w), w, request);
    expect(decided.value.rank).toBe(1);
  });

  it("échéance dépassée : Hh1AuthorityUnresolved, puis reprise identique", async () => {
    const w = world();
    const request = issue();
    await expect(decide(authority(w, emulator.store(w.store), { deadline: AbortSignal.abort() }), w, request))
      .rejects.toBeInstanceOf(Hh1AuthorityUnresolved);
    expect((await decide(authority(w), w, request)).value.rank).toBe(1);
  });
});

describe("CR-3.5 / CR-3.6 — tête retardée, gel", () => {
  it("tête retardée volontairement : head() et confirm la rattrapent par parcours", async () => {
    const w = world();
    for (let i = 0; i < 3; i++) await decide(authority(w), w, issue());
    const raw = emulator.store(w.store);
    const stale = await raw.getWithMetadata(`hh1/${w.epoch}/head`, { type: "text", consistency: "strong" });
    // Ramener la tête au rang 1 (simulation d'avances perdues), en conservant `done`.
    const rank1 = (await authority(w).at(1))!;
    await raw.set(`hh1/${w.epoch}/head`, canonical({ rank: 1, digest: digest(canonical(rank1.value)), frozen: false }),
      { onlyIfMatch: stale!.etag! });
    expect(verifySigned("head", await authority(w).head(randomUUID()), w.publicKey).rank).toBe(3);
    const next = await decide(authority(w), w, issue());
    expect(next.value.rank).toBe(4);
    expect((await verifyChain(authority(w), w)).rank).toBe(4);
  });

  it("gel : admission et confirmation refusées, tête gelée signée, queue hors coupe détectée", async () => {
    const w = world();
    const pending = issue();
    for (let i = 0; i < 2; i++) await decide(authority(w), w, issue());
    expect(await authority(w).freeze()).toMatchObject({ rank: 2 });
    await expect(decide(authority(w), w, pending)).rejects.toThrow("HH1 authority frozen");
    const head = verifySigned("head", await authority(w).head(randomUUID()), w.publicKey);
    expect(head).toMatchObject({ frozen: true, rank: 2 });
    expect(await authority(w).freeze()).toMatchObject({ rank: 2 });
    // Une entrée glissée au-delà de la coupe gelée rend la tête illisible (fail-closed).
    const forged = (await authority(w).at(2))!;
    await emulator.store(w.store).set(`hh1/${w.epoch}/rank/3`, canonical({ ...forged, value: { ...forged.value, rank: 3 } }),
      { onlyIfNew: true });
    await expect(authority(w).head(randomUUID())).rejects.toThrow("beyond a frozen head");
  });
});

describe("CR-3.7 et intégration B2.5", () => {
  it("l'adaptateur n'émet que des écritures conditionnelles, aucune suppression ni listing", async () => {
    const w = world();
    const before = emulator.requests.length;
    for (let i = 0; i < 3; i++) await decide(authority(w), w, issue());
    await authority(w).freeze();
    const mine = emulator.requests.slice(before);
    expect(mine.filter((r) => r.method === "PUT").every((r) => r.conditional !== null)).toBe(true);
    expect(mine.filter((r) => r.method === "DELETE")).toEqual([]);
    expect(mine.every((r) => decodeURIComponent(r.path).includes(`/hh1/${w.epoch}/`))).toBe(true);
  });

  it("rotation : deux époques signées par l'adaptateur, vérifiées par le trousseau certifié", async () => {
    const root = generateKeyPairSync("ed25519");
    const epochs = [{ ...world(), keyId: "k-0" }, { ...world(), keyId: "k-1" }];
    const ring = new Hh1KeyRing(environment, root.publicKey, epochs.map((w) => rootSign("key-certificate", {
      version: 1, environment, epoch: w.epoch, keyId: w.keyId, validFrom: "2026-01-01T00:00:00.000Z",
      publicKey: w.publicKey.export({ format: "der", type: "spki" }).toString("hex"),
      encryptionKeyDigest: encryptionKeyDigest(w.encryptionKey) }, root.privateKey)));
    for (const w of epochs) {
      for (let i = 0; i < 3; i++) await decide(authority(w), w, issue());
      for (let rank = 1; rank <= 3; rank++) expect(ring.assertDecision((await authority(w).at(rank))!).rank).toBe(rank);
    }
    // Une entrée de l'époque 1 présentée comme de l'époque 2 : signature invalide.
    const crossed = (await authority(epochs[0]).at(1))!;
    expect(() => ring.assertDecision({ ...crossed, value: { ...crossed.value, epoch: epochs[1].epoch } })).toThrow();
  });
});
});
