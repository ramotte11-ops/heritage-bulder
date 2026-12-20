import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Hh1SinkUnresolved, type Hh1Sink } from "../hh1-continuity";
import { canonical, digest, opaqueId, type Decision, type Signed } from "../hh1-proof";
import { FakeCopyDatabase, FakeObjectStore, FakeStripeAnchors } from "../testing/hh1-fake-stores";
import { Hh1DatabaseSink, supabaseCopyDatabase } from "./database-sink";
import { anchorDecision, anchorValue, HH1_ANCHOR_KEY, parseAnchor, stripeDirectIds, stripeWitnesses } from "./stripe-anchor";
import { Hh1StorageSink, storagePath, supabaseObjectStore, type SupabaseBucketApi } from "./storage-sink";

// Vague 3, lot A — puits S2 (Storage), S3 (base) et ancrages Stripe sur leurs
// doubles de test. La sémantique réelle de S3 est prouvée sur PostgreSQL local
// (hh1-sinks/database-sink.pg.test.ts) ; celle de Supabase Storage et de Stripe
// reste à qualifier en B2.6 (H-STOR, H-ANCHOR).

const environment = "isolated";
const epoch = randomUUID();

function decisionAt(rank: number, operationId: string = randomUUID(), accepted = true): Signed<Decision> {
  return { value: { version: 1, environment, epoch, rank, previous: null, operationId, generation: 1,
    candidateDigest: "c".repeat(64), accepted, decidedAt: "2026-02-01T12:00:00.000Z", expiresAt: null }, signature: "s".repeat(128) };
}
const recordAt = (rank: number, operationId?: string) => canonical({ decision: decisionAt(rank, operationId), receipt: "{}" });

type Subject = { name: string; make(): { sink: Hh1Sink; faults: { faults: string[]; down: boolean } } };
const subjects: Subject[] = [
  { name: "S2 Storage", make() { const store = new FakeObjectStore(); return { sink: new Hh1StorageSink(store), faults: store }; } },
  { name: "S3 base", make() { const db = new FakeCopyDatabase(); return { sink: new Hh1DatabaseSink(db, environment), faults: db }; } },
];

describe.each(subjects)("contrat Hh1Sink — $name", ({ make }) => {
  it("création seule : stored, puis exists-identical, puis conflict pour une autre valeur", async () => {
    const { sink } = make();
    const record = recordAt(1);
    expect(await sink.put(epoch, 1, record)).toBe("stored");
    expect(await sink.put(epoch, 1, record)).toBe("exists-identical");
    expect(await sink.put(epoch, 1, recordAt(1))).toBe("conflict");
    expect(await sink.read(epoch, 1)).toBe(record);
    expect(await sink.read(epoch, 2)).toBeNull();
    expect(await sink.maxRank(epoch)).toBe(1);
    expect(await sink.maxRank(randomUUID())).toBe(0);
  });

  it("enregistrement qui ne correspond pas à son rang : conflict, rien n'est écrit", async () => {
    const { sink } = make();
    expect(await sink.put(epoch, 2, recordAt(3))).toBe("conflict");
    expect(await sink.read(epoch, 2)).toBeNull();
  });

  it("réponse perdue après l'effet : la relecture reconnaît la copie (stored), sans doublon", async () => {
    const { sink, faults } = make();
    const record = recordAt(1);
    faults.faults.push("after");
    expect(await sink.put(epoch, 1, record)).toBe("stored");
    expect(await sink.put(epoch, 1, record)).toBe("exists-identical");
  });

  it("réponse perdue alors qu'une AUTRE valeur occupe déjà le rang : conflict, jamais stored", async () => {
    const { sink, faults } = make();
    const first = recordAt(1);
    expect(await sink.put(epoch, 1, first)).toBe("stored");
    faults.faults.push("before", "before");
    expect(await sink.put(epoch, 1, recordAt(1))).toBe("conflict");
    expect(await sink.read(epoch, 1)).toBe(first);
  });

  it("panne avant l'effet : nouvelle tentative identique, copie posée une seule fois", async () => {
    const { sink, faults } = make();
    faults.faults.push("before");
    expect(await sink.put(epoch, 1, recordAt(1))).toBe("stored");
  });

  it("service indisponible : Hh1SinkUnresolved (jamais un refus, jamais une absence)", async () => {
    const { sink, faults } = make();
    faults.down = true;
    await expect(sink.put(epoch, 1, recordAt(1))).rejects.toBeInstanceOf(Hh1SinkUnresolved);
    await expect(sink.read(epoch, 1)).rejects.toBeInstanceOf(Hh1SinkUnresolved);
    await expect(sink.maxRank(epoch)).rejects.toBeInstanceOf(Hh1SinkUnresolved);
  });

  it("échéance dépassée : aucune requête, Hh1SinkUnresolved", async () => {
    const { sink } = make();
    const late = sink instanceof Hh1StorageSink
      ? new Hh1StorageSink(new FakeObjectStore(), AbortSignal.abort())
      : new Hh1DatabaseSink(new FakeCopyDatabase(), environment, AbortSignal.abort());
    await expect(late.put(epoch, 1, recordAt(1))).rejects.toBeInstanceOf(Hh1SinkUnresolved);
  });

  it("20 copies concurrentes de valeurs différentes au même rang : une seule est retenue", async () => {
    const { sink } = make();
    const records = Array.from({ length: 20 }, () => recordAt(5));
    const outcomes = await Promise.all(records.map((record) => sink.put(epoch, 5, record)));
    expect(outcomes.filter((o) => o === "stored")).toHaveLength(1);
    expect(outcomes.filter((o) => o === "conflict")).toHaveLength(19);
    expect(records[outcomes.indexOf("stored")]).toBe(await sink.read(epoch, 5));
  });
});

describe("S2 — disposition et adaptateur Supabase Storage", () => {
  it("rang sur 12 chiffres : l'ordre des noms est l'ordre des rangs", async () => {
    expect(storagePath(epoch, 42)).toBe(`hh1/${epoch}/r/000000000042.json`);
    const store = new FakeObjectStore();
    const sink = new Hh1StorageSink(store);
    for (const rank of [9, 10, 100]) await sink.put(epoch, rank, recordAt(rank));
    expect(await sink.maxRank(epoch)).toBe(100);
  });

  const bucket = () => {
    const files = new Map<string, string>();
    const calls: string[] = [];
    const api: SupabaseBucketApi & { failNext?: unknown } = {
      async upload(path, body, options) {
        calls.push(`upload upsert=${options.upsert}`);
        if (api.failNext) { const error = api.failNext; api.failNext = undefined; return { data: null, error }; }
        if (files.has(path)) return { data: null, error: { statusCode: "409", message: "The resource already exists" } };
        files.set(path, String(body));
        return { data: { path }, error: null };
      },
      async download(path) {
        if (api.failNext) { const error = api.failNext; api.failNext = undefined; return { data: null, error }; }
        const body = files.get(path);
        return body === undefined ? { data: null, error: { statusCode: "404", message: "Object not found" } }
          : { data: new Blob([body]), error: null };
      },
      async list(folder, options) {
        calls.push(`list ${options.sortBy.order} ${options.limit}`);
        const names = [...files.keys()].filter((p) => p.startsWith(`${folder}/`)).map((p) => p.slice(folder.length + 1)).sort().reverse();
        return { data: names.slice(0, options.limit).map((name) => ({ name })), error: null };
      },
    };
    return { api, calls };
  };

  it("envoi sans upsert ; 409 documenté → exists ; 404 → absence ; autre erreur → issue inconnue", async () => {
    const { api, calls } = bucket();
    const store = supabaseObjectStore(api);
    expect(await store.create("hh1/x/r/000000000001.json", "a")).toBe("created");
    expect(await store.create("hh1/x/r/000000000001.json", "b")).toBe("exists");
    expect(calls.every((c) => !c.startsWith("upload") || c === "upload upsert=false")).toBe(true);
    expect(await store.read("hh1/x/r/000000000001.json")).toBe("a");
    expect(await store.read("hh1/x/r/000000000002.json")).toBeNull();
    api.failNext = { statusCode: "500", message: "Internal" };
    await expect(store.read("hh1/x/r/000000000001.json")).rejects.toThrow("HH1 storage download failed");
    api.failNext = { status: 503, message: "unavailable" };
    await expect(store.create("hh1/x/r/000000000003.json", "c")).rejects.toThrow("HH1 storage upload failed");
  });

  it("dernier rang par un seul listage trié décroissant", async () => {
    const { api, calls } = bucket();
    const sink = new Hh1StorageSink(supabaseObjectStore(api));
    for (const rank of [1, 2, 3]) await sink.put(epoch, rank, recordAt(rank));
    expect(await sink.maxRank(epoch)).toBe(3);
    expect(calls.filter((c) => c.startsWith("list"))).toEqual(["list desc 1"]);
  });

  it("panne 5xx à l'envoi : le puits relit, puis réessaie, sans jamais remplacer", async () => {
    const { api } = bucket();
    const sink = new Hh1StorageSink(supabaseObjectStore(api));
    api.failNext = { statusCode: "500" };
    expect(await sink.put(epoch, 1, recordAt(1))).toBe("stored");
  });
});

describe("S3 — adaptateur Supabase (rpc)", () => {
  it("appelle les fonctions *_v1 ; une erreur n'est jamais une absence ; 22023 est un défaut déterministe", async () => {
    const calls: string[] = [];
    let next: { data: unknown; error: unknown } = { data: null, error: null };
    const db = supabaseCopyDatabase({ rpc: async (fn, args) => { calls.push(`${fn}:${Object.keys(args).join(",")}`); return next; } });
    next = { data: "stored", error: null };
    expect(await db.put(environment, epoch, 1, "{}")).toBe("stored");
    next = { data: null, error: null };
    expect(await db.read(environment, epoch, 1)).toBeNull();
    next = { data: 7, error: null };
    expect(await db.maxRank(environment, epoch)).toBe(7);
    next = { data: null, error: { code: "PGRST301" } };
    await expect(db.read(environment, epoch, 1)).rejects.toThrow("HH1 copy database call failed");
    next = { data: "peut-être", error: null };
    await expect(db.put(environment, epoch, 1, "{}")).rejects.toThrow("HH1 copy database call failed");
    expect(calls[0]).toBe("hh1_copy_put_v1:p_environment,p_epoch,p_rank,p_record");
    next = { data: null, error: { code: "22023" } };
    const sink = new Hh1DatabaseSink(db, environment);
    await expect(sink.put(epoch, 1, recordAt(1))).rejects.toThrow("HH1 copy malformed");
  });
});

describe("Ancrages Stripe — témoins, jamais autorité", () => {
  const payment = "pi_3TestAnchor0001";
  const anchors = () => { const port = new FakeStripeAnchors(); port.metadata.set(payment, { heritage_order_id: "o" }); return port; };

  it("pose idempotente ; les métadonnées existantes de la commande sont conservées", async () => {
    const port = anchors();
    const entry = decisionAt(4);
    expect(await anchorDecision(port, payment, entry)).toBe("stored");
    expect(await anchorDecision(port, payment, entry)).toBe("exists-identical");
    expect(port.metadata.get(payment)).toEqual({ heritage_order_id: "o", [HH1_ANCHOR_KEY]: anchorValue(entry.value) });
    expect(port.writes).toBe(1);
  });

  it("un ancrage différent déjà présent n'est jamais remplacé : conflict", async () => {
    const port = anchors();
    await anchorDecision(port, payment, decisionAt(4));
    expect(await anchorDecision(port, payment, decisionAt(5))).toBe("conflict");
    expect(parseAnchor(port.metadata.get(payment)![HH1_ANCHOR_KEY])!.rank).toBe(4);
  });

  it("un refus n'est jamais ancré ; un paiement inconnu ou mal formé est refusé", async () => {
    const port = anchors();
    await expect(anchorDecision(port, payment, decisionAt(4, randomUUID(), false))).rejects.toThrow("never anchored");
    await expect(anchorDecision(port, "pi_3Unknown00000001", decisionAt(4))).rejects.toThrow("not found");
    await expect(anchorDecision(port, "ch_123", decisionAt(4))).rejects.toThrow("payment reference");
    expect(port.writes).toBe(0);
  });

  it("réponse perdue à l'écriture : la relecture tranche ; Stripe indisponible : issue inconnue", async () => {
    const port = anchors();
    port.faults.push("after");
    expect(await anchorDecision(port, payment, decisionAt(4))).toBe("stored");
    const down = anchors();
    down.down = true;
    await expect(anchorDecision(down, payment, decisionAt(4))).rejects.toBeInstanceOf(Hh1SinkUnresolved);
  });

  it("témoins : seuls les ancrages de l'environnement et de l'époque comptent ; les autres sont signalés", async () => {
    const port = anchors();
    const entry = decisionAt(4);
    await anchorDecision(port, payment, entry);
    port.metadata.set("pi_3TestAnchor0002", { [HH1_ANCHOR_KEY]: "production:x:1:y" });
    port.metadata.set("pi_3TestAnchor0003", {});
    const result = await stripeWitnesses(port, [payment, "pi_3TestAnchor0002", "pi_3TestAnchor0003"], environment, epoch);
    expect(result.witnesses).toEqual([{ source: `stripe:${payment}`, rank: 4, digest: digest(canonical(entry.value)) }]);
    expect(result.invalid).toEqual(["pi_3TestAnchor0002"]);
    expect(result.unanchored).toEqual(["pi_3TestAnchor0003"]);
  });

  it("identifiants HH1 dérivés de la commande : stables, distincts, au format opaque", () => {
    const order = randomUUID();
    const ids = stripeDirectIds(environment, order);
    expect(stripeDirectIds(environment, order)).toEqual(ids);
    for (const id of Object.values(ids)) expect(id).toMatch(opaqueId);
    expect(new Set(Object.values(ids)).size).toBe(3);
    expect(stripeDirectIds("production", order).operationId).not.toBe(ids.operationId);
    expect(stripeDirectIds(environment, randomUUID()).operationId).not.toBe(ids.operationId);
    expect(() => stripeDirectIds(environment, "cs_test_x")).toThrow();
  });
});
