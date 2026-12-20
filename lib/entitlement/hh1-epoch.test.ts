import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startBlobsEmulator, type BlobsEmulator } from "../blobs/testing/blobs-emulator";
import type { DecisionStore } from "../blobs/write-decision";
import { Hh1BlobsAuthority } from "./hh1-authority-blobs";
import { CHAIN_RANKS_PER_EPOCH } from "./hh1-capacity";
import {
  EPOCH_TIMING, epochStatus, planEpoch, routeOperation, type EpochAuthorityReader, type EpochBinding, type EpochPhase, type EpochPlanFacts,
} from "./hh1-epoch";
import { canonical, digest, sealCandidate, type Candidate, type Header, type Request } from "./hh1-proof";

// Préparation vague 4 — époques et drainage avant gel (R5, R7). Le plan et le
// routage sont purs ; le statut d'une opération est lu sur le vrai adaptateur
// Blobs (émulateur atomique), gel en vol compris.

const base: EpochPlanFacts = { phase: "active", chainRanks: 10, rotationRequested: false, compromise: false, nextEpochReady: false,
  phaseSince: null, inFlight: 0, now: 1_000_000 };
const sealFor = EPOCH_TIMING.maxInvocationMs + EPOCH_TIMING.sealMarginMs;

describe("Plan d'époque : changement sur événement seulement, drainage, scellement, gel", () => {
  it("aucune rotation au calendrier : rien ne se passe sans événement ni longueur de chaîne", () => {
    expect(planEpoch(base)).toEqual({ step: "keep" });
  });

  it("chaîne longue : préparation à 50 %, rotation à 80 % seulement si l'époque suivante est prête", () => {
    expect(planEpoch({ ...base, chainRanks: CHAIN_RANKS_PER_EPOCH * 0.5 })).toEqual({ step: "prepare-next", reason: "chain length" });
    expect(planEpoch({ ...base, chainRanks: CHAIN_RANKS_PER_EPOCH * 0.5, nextEpochReady: true })).toEqual({ step: "keep" });
    expect(planEpoch({ ...base, chainRanks: CHAIN_RANKS_PER_EPOCH * 0.8 })).toEqual({ step: "prepare-next", reason: "chain length" });
    expect(planEpoch({ ...base, chainRanks: CHAIN_RANKS_PER_EPOCH * 0.8, nextEpochReady: true })).toEqual({ step: "start-drain", reason: "chain length" });
    expect(planEpoch({ ...base, rotationRequested: true, nextEpochReady: true })).toEqual({ step: "start-drain", reason: "rotation" });
  });

  it("drainage : jusqu'à épuisement des opérations en cours, borné à 15 minutes, puis scellement", () => {
    const draining = { ...base, phase: "draining" as const, phaseSince: base.now, nextEpochReady: true };
    expect(planEpoch({ ...draining, inFlight: 3 })).toEqual({ step: "wait", remainingMs: EPOCH_TIMING.drainMaxMs });
    expect(planEpoch({ ...draining, inFlight: 0 })).toEqual({ step: "seal" });
    expect(planEpoch({ ...draining, inFlight: 3, now: base.now + EPOCH_TIMING.drainMaxMs })).toEqual({ step: "seal" });
  });

  it("scellement : aucun gel avant la fin de toute invocation démarrée avant l'annonce (R5)", () => {
    const sealing = { ...base, phase: "sealing" as const, phaseSince: base.now, inFlight: 2 };
    expect(planEpoch({ ...sealing, now: base.now + sealFor - 1 })).toEqual({ step: "wait", remainingMs: 1 });
    expect(planEpoch({ ...sealing, now: base.now + sealFor })).toEqual({ step: "freeze", leftovers: 2 });
    expect(planEpoch({ ...base, phase: "frozen" })).toEqual({ step: "keep" });
  });

  it("compromission : plus aucune signature, scellement immédiat, même en drainage", () => {
    expect(planEpoch({ ...base, compromise: true })).toEqual({ step: "seal" });
    expect(planEpoch({ ...base, phase: "draining", compromise: true, inFlight: 5, phaseSince: base.now })).toEqual({ step: "seal" });
  });
});

describe("Routage : une opération n'est jamais décidée dans deux époques", () => {
  const PHASES: (EpochPhase | null)[] = [null, "active", "draining", "sealing", "frozen"];
  const STATUSES: EpochBinding["status"][] = ["decided", "undecided", "anomaly", "unknown"];

  it("toutes les combinaisons : quitter l'époque liée exige qu'elle soit gelée ET sans décision", () => {
    for (const boundEpoch of [null, "old", "active"]) for (const boundPhase of PHASES) for (const status of STATUSES) {
      const route = routeOperation({ boundEpoch, boundPhase, status }, "active");
      if (boundEpoch === null) { expect(route).toEqual({ route: "bind", epoch: "active" }); continue; }
      if (route.route === "rebind") {
        expect(boundPhase).toBe("frozen");
        expect(status).toBe("undecided");
        expect(route).toEqual({ route: "rebind", from: "old", to: "active" });
      }
      if (status === "decided") expect(route).toEqual({ route: "bound", epoch: boundEpoch });
      if (status === "anomaly") expect(route.route).toBe("hold");
      if (status === "unknown") expect(route.route).toBe("wait");
    }
    expect(routeOperation({ boundEpoch: "old", boundPhase: "draining", status: "undecided" }, "active")).toEqual({ route: "bound", epoch: "old" });
    expect(routeOperation({ boundEpoch: "old", boundPhase: "sealing", status: "undecided" }, "active").route).toBe("wait");
    expect(routeOperation({ boundEpoch: "active", boundPhase: "frozen", status: "undecided" }, "active").route).toBe("hold");
  });
});

describe("Statut d'une opération dans une époque, sur le vrai adaptateur Blobs", () => {
  let emulator: BlobsEmulator;
  beforeAll(async () => { emulator = await startBlobsEmulator("atomic"); });
  afterAll(async () => { await emulator.stop(); });

  const environment = "isolated";
  function epoch() {
    const pair = generateKeyPairSync("ed25519");
    const w = { epoch: randomUUID(), keyId: "k", encryptionKey: randomBytes(32), signingKey: pair.privateKey, store: `hh1-${randomUUID()}` };
    const authority = (store: DecisionStore = emulator.store(w.store)) => new Hh1BlobsAuthority({ environment, epoch: w.epoch,
      keyId: w.keyId, encryptionKey: w.encryptionKey, signingKey: w.signingKey, store, now: () => "2026-02-01T12:00:00.000Z" });
    return { ...w, authority };
  }
  const issue = (): Request => ({ operationId: randomUUID(), authorizationId: randomUUID(), actorId: randomUUID(), rightId: randomUUID(),
    kind: "issue", origin: "heritage_gift", provenanceRef: null, offerId: "intemporel", policyVersion: 1, extendUntil: null });
  type E = ReturnType<typeof epoch>;
  async function prepare(e: E, a: Hh1BlobsAuthority, request: Request) {
    const header: Header = { version: 1, environment, epoch: e.epoch, operationId: request.operationId, generation: 1, keyId: e.keyId,
      parametersDigest: digest(canonical(request)) };
    const candidate: Candidate = { request, priorHash: null, priorExpiry: null, priorRevision: 0, priorOrigin: null, nextHash: "a".repeat(64), months: 12 };
    expect(await a.admit(header, request.authorizationId)).toBeNull();
    const reference = `${e.epoch}/${request.operationId}/1`;
    await a.create(reference, sealCandidate(header, candidate, e.encryptionKey));
    return { header, candidate, stored: digest((await a.read(reference))!) };
  }

  it("décidée avant le gel : « decided », l'opération reste dans son époque", async () => {
    const e = epoch();
    const request = issue();
    const p = await prepare(e, e.authority(), request);
    await e.authority().confirm(p.header, p.stored, p.candidate, true);
    await e.authority().freeze();
    expect(await epochStatus(e.authority(), request.operationId)).toBe("decided");
  });

  it("admise sans décision puis gelée : « undecided », la confirmation tardive est refusée, l'opération peut être reliée", async () => {
    const e = epoch();
    const request = issue();
    const p = await prepare(e, e.authority(), request);
    await e.authority().freeze();
    await expect(e.authority().confirm(p.header, p.stored, p.candidate, true)).rejects.toThrow("HH1 authority frozen");
    expect(await epochStatus(e.authority(), request.operationId)).toBe("undecided");
    expect(await epochStatus(e.authority(), randomUUID())).toBe("undecided");
    expect(routeOperation({ boundEpoch: e.epoch, boundPhase: "frozen", status: "undecided" }, "next").route).toBe("rebind");
  });

  it("R5 — gel EN VOL (règle de scellement violée) : chaîne au-delà du gel → « anomaly », mode sûr, jamais redécidée ailleurs", async () => {
    const e = epoch();
    const request = issue();
    const p = await prepare(e, e.authority(), request);
    // Le gel survient entre la lecture de la tête par la confirmation et l'écriture de son intention.
    const inner = emulator.store(e.store);
    let armed = true;
    const racing: DecisionStore = {
      getWithMetadata: (key, options) => inner.getWithMetadata(key, options),
      set: async (key, value, options) => {
        if (armed && key.endsWith(`/op/${request.operationId}`)) { armed = false; await e.authority().freeze(); }
        return inner.set(key, value, options);
      },
    };
    await e.authority(racing).confirm(p.header, p.stored, p.candidate, true);
    const status = await epochStatus(e.authority(), request.operationId);
    expect(status).toBe("anomaly");
    expect(routeOperation({ boundEpoch: e.epoch, boundPhase: "frozen", status }, "next")).toEqual({ route: "hold", reason: "chain beyond a frozen head" });
  });

  it("défense en profondeur : une décision de rang supérieur à une tête gelée lue est une anomalie, même sans erreur de lecture", async () => {
    const head = { value: { version: 1 as const, environment, epoch: randomUUID(), challenge: "c", frozen: true, rank: 1, digest: null }, signature: "s" };
    const entry = (rank: number) => ({ value: { version: 1 as const, environment, epoch: head.value.epoch, rank, previous: null, operationId: randomUUID(),
      generation: 1, candidateDigest: "c".repeat(64), accepted: true, decidedAt: "2026-02-01T12:00:00.000Z", expiresAt: null }, signature: "s" });
    expect(await epochStatus({ head: async () => head, decision: async () => entry(2) }, randomUUID())).toBe("anomaly");
    expect(await epochStatus({ head: async () => head, decision: async () => entry(1) }, randomUUID())).toBe("decided");
  });

  it("autorité injoignable ou réponse incohérente : « unknown », attente", async () => {
    const down: EpochAuthorityReader = { head: async () => { throw new Error("réseau"); }, decision: async () => null };
    expect(await epochStatus(down, randomUUID())).toBe("unknown");
    const e = epoch();
    const flaky: EpochAuthorityReader = { head: (c) => e.authority().head(c), decision: async () => { throw new Error("réseau"); } };
    expect(await epochStatus(flaky, randomUUID())).toBe("unknown");
  });
});
