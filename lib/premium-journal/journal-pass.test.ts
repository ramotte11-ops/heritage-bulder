import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inParallel, PARALLEL } from "./bounded-work";
import type { AccessEventRow, PremiumReadModel } from "./journal-export";
import type { KeyConsumptionDeps } from "./key-consumption";
import { grantPath, type PremiumTerm } from "./premium-journal";
import { JOURNAL_PASS_MS, passPlan, runJournalPass, type ScheduledJournalResult } from "./runtime";
import { FakePremiumEngine } from "./testing/fake-engine";
import { memoryJournalStore, pause, type StoreDelays } from "./testing/memory-store";

// QG-QUAL-01 — durée d'un passage de `commerce-reconcile`. Horloge simulée :
// le résultat dépend du nombre d'appels successifs, jamais de la machine. Les
// délais sont ceux relevés en production le 22 décembre 2026 : 35 listes
// successives d'un journal presque vide y prenaient 10,7 secondes.

const DAY = 86_400_000;
const START = Date.parse("2026-12-27T21:05:00.000Z");
const PRODUCTION: StoreDelays = { list: 300, read: 120, write: 160 };
const DATABASE = 80;

/** `perDay` ventes par jour sur 36 jours, chacune publiée : une attribution et une échéance. */
function bench(perDay: number, delays: StoreDelays = PRODUCTION) {
  const now = () => new Date();
  const memory = memoryJournalStore(delays);
  const engine = new FakePremiumEngine(now);
  const events: AccessEventRow[] = [];
  const terms = new Map<string, PremiumTerm>();
  const verified = new Set<string>();
  for (let day = 0; day < 36; day += 1) {
    for (let i = 0; i < perDay; i += 1) {
      const at = new Date(START - day * DAY - (i + 1) * 60_000).toISOString().replace("Z", "000Z");
      const [memorialId, ownerId] = [randomUUID(), randomUUID()];
      engine.addMemorial(memorialId, ownerId, "complet", at);
      const term = { firstPublishedAt: at, completeStartedAt: at, completeUntil: `2036${at.slice(4)}` };
      engine.state.memorials.get(memorialId)!.term = term;
      terms.set(memorialId, term);
      const externalReference = `stripe:cs_test_${events.length}`;
      engine.state.grants.set(`direct_payment:${externalReference}`, { memorialId, ownerId, at });
      events.push({ id: randomUUID(), source: "direct_payment", externalReference, memorialId, ownerId, at });
    }
  }
  events.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1));
  const deps: KeyConsumptionDeps = { store: memory.store, now, engine: new Proxy(engine, { get(target, name) {
    const member = target[name as keyof FakePremiumEngine] as unknown;
    if (typeof member !== "function") return member;
    return async (...args: unknown[]) => {
      await pause(DATABASE);
      if (name === "readAccessEvent") verified.add(String(args[1]));
      return (member as (...a: unknown[]) => unknown).apply(target, args);
    };
  } }) };
  const model = {
    async accessEvents(since: string, after: { at: string; id: string } | null, limit: number) {
      await pause(DATABASE);
      return events.filter((e) => e.at >= since && (!after || e.at > after.at || (e.at === after.at && e.id > after.id))).slice(0, limit);
    },
    async completeMemorials(since: string, after: string | null, limit: number, until?: string) {
      await pause(DATABASE);
      return [...terms].filter(([id, t]) => t.completeStartedAt >= since && (!until || t.completeStartedAt < until) && (!after || id > after))
        .sort(([a], [b]) => (a < b ? -1 : 1)).slice(0, limit).map(([id, term]) => ({ id, term }));
    },
    async memorials(ids: readonly string[]) {
      await pause(DATABASE);
      return new Map(ids.map((id) => [id, { id, term: terms.get(id)! }]));
    },
  } as unknown as PremiumReadModel;
  const reported: string[] = [];
  async function pass(): Promise<ScheduledJournalResult & { ms: number }> {
    const from = Date.now();
    let ms = 0;
    const running = runJournalPass(deps, model, async (path) => { await pause(DATABASE); reported.push(path); })
      .then((result) => { ms = Date.now() - from; return result; });
    for (let i = 0; ms === 0 && i < 400; i += 1) await vi.advanceTimersByTimeAsync(50);
    return { ...(await running), ms };
  }
  /** Un journal déjà tenu : ce que les ventes et publications ont écrit, sans délai. */
  async function filled() {
    const quick = memoryJournalStore();
    const { exportInitialJournal } = await import("./journal-export");
    const source = { ...model, redeemedKeyEntitlements: async () => [], keylessRedeemedEntitlements: async () => [] } as PremiumReadModel;
    const done = exportInitialJournal({ ...deps, store: quick.store }, { ...source,
      accessEvents: (_since, after, limit) => source.accessEvents("", after, limit),
      completeMemorials: (_since, after, limit) => source.completeMemorials("", after, limit) });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await done).toMatchObject({ succeeded: true });
    for (const [key, value] of quick.values) memory.values.set(key, value);
    vi.setSystemTime(START);
  }
  return { memory, engine, deps, pass, filled, reported, verified, events, terms };
}

beforeEach(() => { vi.useFakeTimers({ now: START }); });
afterEach(() => { vi.useRealTimers(); });

describe("plan d'un passage", () => {
  it("couvre 35 jours et aujourd'hui, chacun une fois, et onze tours les rendent tous dus", () => {
    const due = new Set<string>();
    for (let turn = 0; turn < 11; turn += 1) {
      const plan = passPlan(new Date(START + turn * 300_000));
      const days = plan.flatMap((period) => period.days);
      expect(new Set(days).size).toBe(36);
      expect(days).toHaveLength(36);
      expect(plan[0]).toEqual({ days: ["2026-12-25", "2026-12-26", "2026-12-27"], from: "2026-12-25T00:00:00.000Z", due: true });
      for (const period of plan) {
        expect(period.from.slice(0, 10)).toBe(period.days[0]);
        if (period.due) period.days.forEach((day) => due.add(day));
      }
    }
    expect(due.size).toBe(36);
    expect(due.has("2026-11-22")).toBe(true);
  });
});

describe("durée d'un passage, aux délais de production", () => {
  it("journal presque vide : les 35 jours vérifiés en moins de quatre secondes", async () => {
    const t = bench(0);
    const { ms, ...result } = await t.pass();
    expect(result).toMatchObject({ status: "done", summary: { days: 36, window: 36, anomalies: 0, unresolved: 0 } });
    expect(ms).toBeLessThan(4_000);
  });

  it("trois ventes par jour : tout est vérifié à chaque passage, et plus rien n'est réécrit", async () => {
    const t = bench(3);
    await t.filled();
    const before = t.memory.values.size;
    const first = await t.pass();
    expect(first).toMatchObject({ status: "done", summary: { days: 36, written: 0, anomalies: 0, unresolved: 0 } });
    expect(first.ms).toBeLessThan(JOURNAL_PASS_MS);
    expect(t.verified.size).toBe(108);
    // Le lendemain non plus : chaque échéance était réinscrite chaque jour dans l'index du jour.
    vi.setSystemTime(START + DAY);
    await t.pass();
    expect(t.memory.values.size).toBe(before);
    expect(t.memory.calls.write).toBe(0);
  });

  it("volume que le temps ne permet plus de revoir en une fois : arrêt net, et tout est vérifié en une heure", async () => {
    const t = bench(25);
    await t.filled();
    for (let turn = 0; turn < 11; turn += 1) {
      vi.setSystemTime(START + turn * 300_000);
      const result = await t.pass();
      expect(result).toMatchObject({ status: "done", summary: { anomalies: 0 } });
      expect("summary" in result && result.summary.days).toBeLessThan(36);
      expect(result.ms).toBeLessThanOrEqual(JOURNAL_PASS_MS + 50);
    }
    expect(t.verified.size).toBe(t.events.length);
  }, 60_000);

  it("volume qui déborde même les jours récents : jamais un passage réussi", async () => {
    const t = bench(250);
    await t.filled();
    const result = await t.pass();
    expect(result.status).toBe("incomplete");
    expect(result.ms).toBeLessThanOrEqual(JOURNAL_PASS_MS + 50);
  }, 60_000);
});

describe("preuves manquantes", () => {
  it("une attribution et une échéance absentes du journal sont réécrites, quel que soit leur jour", async () => {
    const t = bench(1);
    await t.filled();
    for (const { externalReference, memorialId } of [t.events[0], t.events[18]]) {
      const path = grantPath("direct_payment", externalReference);
      expect(t.memory.values.delete(path) && t.memory.values.delete(`term/${memorialId}`)).toBe(true);
    }
    expect(await t.pass()).toMatchObject({ status: "done", summary: { written: 4, anomalies: 0 } });
    expect(await t.pass()).toMatchObject({ status: "done", summary: { written: 0, anomalies: 0 } });
  });
});

describe("panne pendant un passage", () => {
  it("journal muet : le passage rend la main à son échéance, incomplet", async () => {
    const t = bench(1);
    t.deps.store.list = () => new Promise(() => {});
    const result = await t.pass();
    expect(result).toMatchObject({ status: "incomplete", summary: { days: 0 } });
    expect(result.ms).toBeLessThanOrEqual(JOURNAL_PASS_MS + 50);
  });

  it("base muette : le passage rend la main, incomplet", async () => {
    const t = bench(1);
    await t.filled();
    t.deps.engine = new Proxy(t.engine, { get: () => () => new Promise(() => {}) });
    const result = await t.pass();
    expect(result.status).toBe("incomplete");
    expect(result.ms).toBeLessThanOrEqual(JOURNAL_PASS_MS + 50);
  });

  it("liste en échec : les autres jours sont vérifiés, mais le passage n'est pas réussi", async () => {
    const t = bench(1);
    await t.filled();
    const { list } = t.memory.store;
    t.deps.store.list = async (options) => { if (options.prefix === "day/2026-12-01/") throw new Error("down"); return list(options); };
    const result = await t.pass();
    expect(result).toMatchObject({ status: "incomplete", summary: { unresolved: 1 } });
    expect(t.verified.size).toBe(35);
  });

  it("une anomalie trouvée avant l'échéance est remontée, une fois par passage", async () => {
    const t = bench(40);
    await t.filled();
    const recent = t.events.at(-1)!;
    t.engine.state.grants.delete(`direct_payment:${recent.externalReference}`);
    const result = await t.pass();
    expect(result).toMatchObject({ summary: { anomalies: 1, reported: 1 } });
    expect(t.reported).toHaveLength(1);
  }, 30_000);
});

describe("travail borné", () => {
  it("ne dépasse jamais la limite, et rend ce que l'échéance a laissé", async () => {
    let [running, most] = [0, 0];
    const each = async () => { running += 1; most = Math.max(most, running); await pause(100); running -= 1; };
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 250);
    const items = Array.from({ length: 5 * PARALLEL }, (_, i) => i);
    const left = inParallel(items, each, controller.signal);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await left).toEqual(items.slice(2 * PARALLEL));
    expect(most).toBe(PARALLEL);
  });

  it("laisse passer une erreur, et ne lance rien après l'échéance", async () => {
    await expect(inParallel([1], async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    const each = vi.fn(async () => {});
    expect(await inParallel([1, 2], each, AbortSignal.abort())).toEqual([1, 2]);
    expect(each).not.toHaveBeenCalled();
  });
});
