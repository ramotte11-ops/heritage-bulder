import { generateKeyPairSync, randomBytes, randomUUID, type KeyObject } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startBlobsEmulator, type BlobsEmulator } from "../blobs/testing/blobs-emulator";
import { Hh1AuthorityUnresolved, Hh1BlobsAuthority } from "./hh1-authority-blobs";
import { Hh1SinkUnresolved, recordText, type Verifier, type Witness } from "./hh1-continuity";
import { canonical, digest, sealCandidate, verifySigned, type Candidate, type Header, type Request } from "./hh1-proof";
import { checkRequiresSafeMode, reconcile, scheduledCheck, type ReconcileOptions } from "./hh1-reconcile";
import { Hh1CopyConflict } from "./hh1-secure";
import { Hh1BlobsSink } from "./hh1-sinks/blobs-sink";
import { MemorySink } from "./hh1-sinks/memory-sink";

// B2.7 — logique pure du réconciliateur et du contrôle planifié. Le rejeu
// réel contre la projection PostgreSQL (CR-7.2) est dans hh1-reconcile.pg.test.ts.

const request = (): Request => ({ operationId: randomUUID(), authorizationId: randomUUID(), actorId: randomUUID(),
  rightId: randomUUID(), kind: "issue", origin: "heritage_gift", provenanceRef: null, offerId: "intemporel", policyVersion: 1,
  extendUntil: null });

function options(requests: Request[], execute: ReconcileOptions["execute"], extra: Partial<ReconcileOptions> = {}): ReconcileOptions {
  return { pending: async (limit) => requests.slice(0, limit), execute, runDeadline: new AbortController().signal,
    remainingMs: () => 13 * 60_000, perDecisionMs: 60_000, limit: 100, ...extra };
}

describe("reconcile — rejeu identique sous budget", () => {
  it("applique, annule, garde l'inconnu en attente et alerte sur l'échec déterministe", async () => {
    const [a, b, c, d] = [request(), request(), request(), request()];
    const report = await reconcile(options([a, b, c, d], async (r) => {
      if (r === a) return { outcome: "applied" };
      if (r === b) return { outcome: "cancelled" };
      if (r === c) throw new Hh1AuthorityUnresolved("rank");
      throw new Error("HH1 candidate divergence");
    }));
    expect(report).toEqual({ stopped: "done", alert: true, entries: [
      { operationId: a.operationId, result: "applied" }, { operationId: b.operationId, result: "cancelled" },
      { operationId: c.operationId, result: "unresolved" },
      { operationId: d.operationId, result: "failed", reason: "HH1 candidate divergence" }] });
  });

  it("une issue inconnue n'est jamais un échec ni un refus, et ne déclenche pas d'alerte", async () => {
    const report = await reconcile(options([request(), request()], async () => {
      const error = new Error("The operation was aborted"); error.name = "AbortError"; throw error;
    }));
    expect(report.entries.map((e) => e.result)).toEqual(["unresolved", "unresolved"]);
    expect(report.alert).toBe(false);
  });

  it("vague 3 : copie requise injoignable → en attente ; copie divergente → échec signalé (mode sûr)", async () => {
    const [a, b] = [request(), request()];
    const report = await reconcile(options([a, b], async (r) => {
      if (r === a) throw new Hh1SinkUnresolved("S3", "put");
      throw new Hh1CopyConflict(4, ["S2"]);
    }));
    expect(report).toEqual({ stopped: "done", alert: true, entries: [
      { operationId: a.operationId, result: "unresolved" },
      { operationId: b.operationId, result: "failed", reason: "HH1 copy conflict at rank 4" }] });
  });

  it("ne commence jamais une décision qui ne pourrait pas finir dans le passage", async () => {
    let remaining = 150_000;
    const executed: string[] = [];
    const report = await reconcile(options([request(), request(), request()], async (r) => {
      executed.push(r.operationId);
      remaining -= 60_000;
      return { outcome: "applied" };
    }, { remainingMs: () => remaining }));
    expect(executed).toHaveLength(2);
    expect(report.stopped).toBe("budget");
  });

  it("échéance du passage : arrêt immédiat ; échéance par décision transmise à execute", async () => {
    const run = new AbortController();
    const seen: AbortSignal[] = [];
    const report = await reconcile(options([request(), request(), request()], async (_r, deadline) => {
      seen.push(deadline);
      run.abort();
      throw new Hh1AuthorityUnresolved("deadline");
    }, { runDeadline: run.signal }));
    expect(report.stopped).toBe("deadline");
    expect(report.entries).toHaveLength(1);
    expect(seen[0].aborted).toBe(true);
  });

  it("par décision : une décision qui dépasse son échéance devient unresolved", async () => {
    const report = await reconcile(options([request()], (_r, deadline) => new Promise((_resolve, reject) => {
      deadline.addEventListener("abort", () => reject(new Error("aborted by deadline")));
    }), { perDecisionMs: 30 }));
    expect(report.entries[0].result).toBe("unresolved");
  });

  it("source indisponible : rapport d'alerte, jamais d'exception", async () => {
    const report = await reconcile({ ...options([], async () => ({ outcome: "applied" })),
      pending: async () => { throw new Error("db down"); } });
    expect(report).toEqual({ entries: [], stopped: "source-unavailable", alert: true });
  });

  it("W8 — un message non HH1 (pouvant contenir une valeur) est masqué", async () => {
    const report = await reconcile(options([request()], async () => { throw new Error("fetch failed https://x/hh1/secret"); }));
    expect(report.entries[0]).toMatchObject({ result: "failed", reason: "erreur non HH1 masquée" });
  });
});

describe("scheduledCheck — contrôle planifié incrémental, lecture seule", () => {
  let emulator: BlobsEmulator;
  beforeAll(async () => { emulator = await startBlobsEmulator("atomic"); });
  afterAll(async () => { await emulator.stop(); });

  async function chain(n: number) {
    const pair = generateKeyPairSync("ed25519");
    const w = { epoch: randomUUID(), encryptionKey: randomBytes(32), signingKey: pair.privateKey, publicKey: pair.publicKey as KeyObject,
      store: `hh1-${randomUUID()}` };
    const a = new Hh1BlobsAuthority({ environment: "isolated", epoch: w.epoch, keyId: "k", encryptionKey: w.encryptionKey,
      signingKey: w.signingKey, store: emulator.store(w.store), now: () => "2026-02-01T12:00:00.000Z" });
    for (let i = 0; i < n; i++) {
      const r = request();
      const candidate: Candidate = { request: r, priorHash: null, priorExpiry: null, priorRevision: 0, priorOrigin: null,
        nextHash: "a".repeat(64), months: 12 };
      const header: Header = { version: 1, environment: "isolated", epoch: w.epoch, operationId: r.operationId, generation: 1,
        keyId: "k", parametersDigest: digest(canonical(r)) };
      await a.admit(header, r.authorizationId);
      await a.create(`${w.epoch}/${r.operationId}/1`, sealCandidate(header, candidate, w.encryptionKey));
      await a.confirm(header, digest((await a.read(`${w.epoch}/${r.operationId}/1`))!), candidate, true);
    }
    const verify: Verifier = (entry) => verifySigned("decision", entry, w.publicKey);
    const sink = new Hh1BlobsSink(emulator.store(w.store));
    const at = async (rank: number): Promise<Witness> => {
      const text = (await sink.read(w.epoch, rank))!;
      return { source: "scheduled-check", rank, digest: digest(canonical(JSON.parse(text).decision.value)) };
    };
    return { w, a, sink, verify, at };
  }
  const zero: Witness = { source: "scheduled-check", rank: 0, digest: null };
  const live = () => new AbortController().signal;

  it("depuis zéro puis incrémental : ne lit que les nouveaux rangs et rend la nouvelle coupe", async () => {
    const { w, sink, verify, at } = await chain(5);
    const full = await scheduledCheck(w.epoch, sink, [], zero, verify, live());
    expect(full).toEqual({ status: "ok", checked: 5, verified: await at(5) });
    const incremental = await scheduledCheck(w.epoch, sink, [], await at(3), verify, live());
    expect(incremental).toEqual({ status: "ok", checked: 2, verified: await at(5) });
    expect(checkRequiresSafeMode(incremental)).toBe(false);
  });

  it("historique réécrit sous la coupe vérifiée : divergent, mode sûr", async () => {
    const { w, sink, verify } = await chain(3);
    const check = await scheduledCheck(w.epoch, sink, [], { source: "scheduled-check", rank: 2, digest: "0".repeat(64) }, verify, live());
    expect(check).toMatchObject({ status: "divergent", reason: "verified cut no longer present" });
    expect(checkRequiresSafeMode(check)).toBe(true);
  });

  it("copie différente au même rang : divergent ; copie en retard : accepté", async () => {
    const { w, sink, verify } = await chain(3);
    const late = new MemorySink();
    await late.put(w.epoch, 1, (await sink.read(w.epoch, 1))!);
    expect((await scheduledCheck(w.epoch, sink, [late], zero, verify, live())).status).toBe("ok");
    const wrong = new MemorySink();
    const record = JSON.parse((await sink.read(w.epoch, 2))!);
    await wrong.put(w.epoch, 2, recordText({ ...record, receipt: record.receipt + " " }));
    expect(await scheduledCheck(w.epoch, sink, [wrong], zero, verify, live()))
      .toMatchObject({ status: "divergent", rank: 2, reason: "copy differs" });
  });

  it("rang annoncé par la tête mais absent : gap", async () => {
    const { w, sink, verify } = await chain(3);
    await emulator.store(w.store).delete(`hh1/${w.epoch}/rank/3`);
    expect(await scheduledCheck(w.epoch, sink, [], zero, verify, live())).toMatchObject({ status: "gap", rank: 3 });
  });

  it("échéance : inconclusive avec la coupe partielle déjà vérifiée, sans mode sûr", async () => {
    const { w, sink, verify, at } = await chain(4);
    const deadline = new AbortController();
    const slowSink = { put: sink.put.bind(sink), read: async (epoch: string, rank: number) => {
      const text = await sink.read(epoch, rank);
      if (rank === 2) deadline.abort();
      return text;
    }, maxRank: (epoch: string) => sink.maxRank(epoch) };
    const check = await scheduledCheck(w.epoch, slowSink, [], zero, verify, deadline.signal);
    expect(check).toEqual({ status: "inconclusive", checked: 2, verified: await at(2) });
    expect(checkRequiresSafeMode(check)).toBe(false);
  });
});
