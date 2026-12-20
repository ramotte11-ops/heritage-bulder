import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startBlobsEmulator, type BlobsEmulator } from "./testing/blobs-emulator";
import { writeDecision, type DecisionOutcome } from "./write-decision";

// CR-2.2 à CR-2.4 — vrai client @netlify/blobs 11.1.12 contre l'émulateur
// officiel. Les scénarios reproduisent les phénomènes mesurés en réel pendant
// la campagne T5-B1 (500/500 manches, 2026-12-19), sans nouvelle campagne.

let atomic: BlobsEmulator;
let raw: BlobsEmulator;
beforeAll(async () => {
  [atomic, raw] = await Promise.all([startBlobsEmulator("atomic"), startBlobsEmulator("raw")]);
});
afterAll(async () => {
  await Promise.all([atomic.stop(), raw.stop()]);
});

const decision = (worker: number) => JSON.stringify({ decisionId: randomUUID(), worker });
const key = () => `hh1/epoch-test/op/${randomUUID()}/1`;

async function contest(emulator: BlobsEmulator, store: string, k: string, workers: number) {
  const values = Array.from({ length: workers }, (_, i) => decision(i));
  const clients = values.map(() => emulator.store(store));
  const outcomes = await Promise.all(values.map((value, i) => writeDecision(clients[i], k, value, { kind: "create" })));
  return { values, outcomes };
}

describe("CR-2.2 — concurrence : 20 créations simultanées, un seul gagnant", () => {
  it("émulateur atomique : exactement 1 won et 19 lost désignant le même gagnant, sur 25 manches", async () => {
    for (let round = 0; round < 25; round++) {
      const k = key();
      const { values, outcomes } = await contest(atomic, "decisions", k, 20);
      const won = outcomes.flatMap((o, i) => (o.outcome === "won" ? [i] : []));
      expect(won).toHaveLength(1);
      const winner = values[won[0]];
      const lost = outcomes.filter((o): o is Extract<DecisionOutcome, { outcome: "lost" }> => o.outcome === "lost");
      expect(lost).toHaveLength(19);
      for (const o of lost) expect(o.current.value).toBe(winner);
      expect(await atomic.store("decisions").get(k, { type: "text", consistency: "strong" })).toBe(winner);
    }
  }, 60_000);

  it("témoin : l'émulateur brut (non atomique) laisse plusieurs « gagnants » — le test ci-dessus dépend bien de l'atomicité", async () => {
    let witnessed = false;
    for (let round = 0; round < 40 && !witnessed; round++) {
      const { outcomes } = await contest(raw, "decisions", key(), 20);
      // Le brut écrit plusieurs fois la même clé : plusieurs `modified:true`,
      // mais la relecture n'en reconnaît toujours qu'un. writeDecision reste
      // juste ; c'est la plateforme qu'il faut atomique pour C2 (trustAck).
      expect(outcomes.filter((o) => o.outcome === "won")).toHaveLength(1);
      const acks = await Promise.all(Array.from({ length: 20 }, async (_, i) => {
        const r = await raw.store("acks").set(`k-${round}`, decision(i), { onlyIfNew: true });
        return r.modified;
      }));
      witnessed = acks.filter(Boolean).length > 1;
    }
    expect(witnessed).toBe(true);
  });
});

describe("CR-2.3 — réponses perdues : le gagnant réel est reconnu par relecture", () => {
  it("perte côté SDK : l'écriture réussit, le SDK réessaie, reçoit 412 → modified:false ; issue won/readback", async () => {
    const k = key();
    const value = decision(0);
    const store = atomic.store("decisions", { faults: [{ kind: "lost-response", method: "PUT" }] });
    const before = atomic.requests.length;
    // Le phénomène lui-même, sans writeDecision : le vrai gagnant lit `false`.
    const naive = await store.set(k, value, { onlyIfNew: true });
    expect(naive.modified).toBe(false);
    const puts = atomic.requests.slice(before).filter((r) => r.method === "PUT");
    expect(puts.map((r) => r.status)).toEqual(["thrown", 412]);
    // Avec writeDecision, rejouée à l'identique (W7) : gagnée, prouvée par relecture.
    expect(await writeDecision(atomic.store("decisions"), k, value, { kind: "create" }))
      .toMatchObject({ outcome: "won", via: "readback" });
  });

  it("perte côté SDK au premier appel de writeDecision : won/readback, jamais lost", async () => {
    const k = key();
    const value = decision(0);
    const store = atomic.store("decisions", { faults: [{ kind: "lost-response", method: "PUT" }] });
    expect(await writeDecision(store, k, value, { kind: "create" })).toMatchObject({ outcome: "won", via: "readback" });
  });

  it("perte côté application : le SDK épuise ses tentatives et lève ; issue won/readback", async () => {
    const k = key();
    const value = decision(0);
    const store = atomic.store("decisions", { loseEveryWriteResponse: true });
    await expect(atomic.store("decisions", { loseEveryWriteResponse: true }).set(key(), value, { onlyIfNew: true }))
      .rejects.toThrow();
    expect(await writeDecision(store, k, value, { kind: "create" })).toMatchObject({ outcome: "won", via: "readback" });
  });

  it("trustAck n'est jamais trompé par une réponse perdue : il relit faute d'accusé positif", async () => {
    const k = key();
    const value = decision(0);
    const store = atomic.store("decisions", { faults: [{ kind: "lost-response", method: "PUT" }] });
    expect(await writeDecision(store, k, value, { kind: "create" }, { trustAck: true }))
      .toMatchObject({ outcome: "won", via: "readback" });
  });

  it("concurrence + pertes : 20 rivaux dont 10 perdent leur réponse → toujours 1 won, 19 lost cohérents", async () => {
    for (let round = 0; round < 10; round++) {
      const k = key();
      const values = Array.from({ length: 20 }, (_, i) => decision(i));
      const outcomes = await Promise.all(values.map((value, i) => writeDecision(
        atomic.store("decisions", i % 2 ? { faults: [{ kind: "lost-response", method: "PUT" }] } : {}),
        k, value, { kind: "create" })));
      const stored = await atomic.store("decisions").get(k, { type: "text", consistency: "strong" });
      expect(outcomes.filter((o) => o.outcome === "won")).toHaveLength(1);
      expect(outcomes[values.indexOf(stored!)]).toMatchObject({ outcome: "won" });
      expect(outcomes.filter((o) => o.outcome === "lost")).toHaveLength(19);
    }
  });
});

describe("issues absent / unresolved distinctes du refus", () => {
  it("coupure avant envoi puis relecture : absent (rien écrit), puis la tentative identique gagne", async () => {
    const k = key();
    const value = decision(0);
    // Le SDK réessaie sur exception : six coupures pour qu'aucune écriture ne parte.
    const faults = Array.from({ length: 6 }, () => ({ kind: "reset" as const, method: "PUT" as const }));
    expect(await writeDecision(atomic.store("decisions", { faults }), k, value, { kind: "create" }))
      .toEqual({ outcome: "absent" });
    expect(await writeDecision(atomic.store("decisions"), k, value, { kind: "create" }))
      .toMatchObject({ outcome: "won" });
  });

  it("écriture perdue et relecture impossible : unresolved, jamais lost ; la reprise identique tranche won", async () => {
    const k = key();
    const value = decision(0);
    const readFaults = Array.from({ length: 6 }, () => ({ kind: "reset" as const, method: "GET" as const }));
    const store = atomic.store("decisions", { loseEveryWriteResponse: true, faults: readFaults });
    expect(await writeDecision(store, k, value, { kind: "create" }))
      .toEqual({ outcome: "unresolved", cause: "readback-failed" });
    expect(await writeDecision(atomic.store("decisions"), k, value, { kind: "create" }))
      .toMatchObject({ outcome: "won", via: "readback" });
  });

  it("502 transitoires : le SDK les absorbe, l'issue reste exacte", async () => {
    const k = key();
    const value = decision(0);
    const store = atomic.store("decisions", { faults: [{ kind: "502", method: "PUT" }, { kind: "502", method: "GET" }] });
    expect(await writeDecision(store, k, value, { kind: "create" })).toMatchObject({ outcome: "won" });
  });

  it("échéance dépassée pendant une écriture retardée : unresolved/deadline", async () => {
    const store = atomic.store("decisions", { faults: [{ kind: "delay", method: "PUT", ms: 200 }] });
    expect(await writeDecision(store, key(), decision(0), { kind: "create" }, { deadline: AbortSignal.timeout(20) }))
      .toEqual({ outcome: "unresolved", cause: "deadline" });
  });
});

describe("remplacement conditionnel (tête, C5)", () => {
  it("onlyIfMatch avec l'etag courant : won ; etag périmé : lost avec la tête actuelle", async () => {
    const k = `hh1/epoch-test/head-${randomUUID()}`;
    const store = atomic.store("decisions");
    const first = await writeDecision(store, k, decision(0), { kind: "create" });
    expect(first.outcome).toBe("won");
    const etag = (first as Extract<DecisionOutcome, { outcome: "won" }>).etag!;
    const second = decision(1);
    const replaced = await writeDecision(store, k, second, { kind: "replace", expectedEtag: etag });
    expect(replaced).toMatchObject({ outcome: "won" });
    const stale = await writeDecision(store, k, decision(2), { kind: "replace", expectedEtag: etag });
    expect(stale).toMatchObject({ outcome: "lost", current: { value: second } });
  });

  it("remplacements concurrents sur la même tête : un seul gagnant", async () => {
    const k = `hh1/epoch-test/head-${randomUUID()}`;
    const created = await writeDecision(atomic.store("decisions"), k, decision(0), { kind: "create" });
    const etag = (created as Extract<DecisionOutcome, { outcome: "won" }>).etag!;
    const outcomes = await Promise.all(Array.from({ length: 20 }, (_, i) =>
      writeDecision(atomic.store("decisions"), k, decision(i + 1), { kind: "replace", expectedEtag: etag })));
    expect(outcomes.filter((o) => o.outcome === "won")).toHaveLength(1);
    expect(outcomes.filter((o) => o.outcome === "lost")).toHaveLength(19);
  });

  it("remplacement d'une clé disparue : absent (anomalie), jamais lost", async () => {
    expect(await writeDecision(atomic.store("decisions"), key(), decision(0),
      { kind: "replace", expectedEtag: '"etag-disparu"' })).toEqual({ outcome: "absent" });
  });
});

describe("CR-2.4 — aucune écriture inconditionnelle, aucune suppression, aucun listing", () => {
  it("toutes les écritures émises par writeDecision portent une condition", async () => {
    const before = atomic.requests.length;
    await contest(atomic, "decisions", key(), 5);
    const mine = atomic.requests.slice(before);
    expect(mine.some((r) => r.method === "PUT")).toBe(true);
    for (const r of mine.filter((r) => r.method === "PUT")) expect(r.conditional).not.toBeNull();
    expect(mine.filter((r) => r.method === "DELETE")).toEqual([]);
    expect(mine.filter((r) => r.method === "GET" && !/\/hh1\//.test(decodeURIComponent(r.path)))).toEqual([]);
  });

  it("le source n'appelle ni delete, ni list, ni set inconditionnel, ni journalisation", () => {
    const source = readFileSync(join(import.meta.dirname, "write-decision.ts"), "utf8")
      .replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(source).not.toMatch(/\.(delete|deleteAll|list|setJSON)\s*\(/);
    expect(source).not.toMatch(/console\./);
    expect(source).not.toMatch(/randomUUID|Math\.random|Date\.now/);
    const sets = source.match(/store\.set\([^)]*\)/g) ?? [];
    expect(sets).toEqual(["store.set(key, value, setOptions)"]);
    expect(source).toMatch(/onlyIfNew: true as const/);
    expect(source).toMatch(/onlyIfMatch: condition\.expectedEtag/);
    expect(source).not.toMatch(/^import /m);
  });
});
