import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { startBlobsEmulator, type BlobsEmulator } from "@/lib/blobs/testing/blobs-emulator";
import type { AdminEntitlementRepository } from "@/lib/adapters/admin-entitlement-repository";
import { SupabaseAdminGiftRepository } from "@/lib/adapters/supabase/admin-gift-repository";
import { emptyDeletionDigest, sealDeletionReceipt } from "@/lib/owner/deletion-ledger";
import { replaceEntitlementActivationKeyAsAdmin } from "@/lib/admin/admin-mutations";
import { hashActivationKey, parseActivationKey } from "@/lib/entitlement/activation-key";
import { consumeKeyWithJournal, journalTerm, type KeyConsumptionDeps } from "./key-consumption";
import {
  activationMemorialId, canonicalTimestamp, claimKeyPath, decodeClaim, decodeGiftIntent, decodeGrant, giftIntentPath, grantPath, keyOperationId, readStrong,
  termPath, type JournalStore, type KeyRequest,
} from "./premium-journal";
import { recentDays, recoverJournal, recoverJournalFull, type RecoveryMode } from "./recovery";
import { changeGift, issueGift } from "./gift-issue";
import { exportInitialJournal, sweepRecentJournal } from "./journal-export";
import { prepareRehearsal, recoverCopy, rehearsalSummary, replaySql } from "./restore-rehearsal";
import { anomalyReporter } from "./runtime";
import { supabasePremiumEngine, type RpcClient } from "./supabase-engine";
import { supabasePremiumReadModel } from "./supabase-read-model";
import { journaledAdminEntitlementRepository, stripeGrantJournal, type JournalGate } from "./wiring";

// S2 raccordement — qualification croisée contre le VRAI moteur SQL
// (toutes les migrations, dont 20261221090000_chef10_s2b_premium_journal),
// sur une base PostgreSQL jetable préparée par
// scripts/db/premium-journal-integration.sh. Ignoré par `npm test`, sans cette
// base ; exécuté en totalité par le job CI « PostgreSQL jetable ».
//
// Les appels passent sous le rôle `service_role` (celui du serveur) ; les
// réponses sont sérialisées par to_jsonb, comme PostgREST (timestamptz à la
// microseconde). Le journal est le vrai client @netlify/blobs sur le banc
// local. « Restauration de Supabase » : la base est recréée depuis une
// copie prise avant les écritures (CREATE DATABASE … TEMPLATE).

const SOCKET = process.env.HERITAGE_S2_PG_SOCKET;
const PRISTINE = "heritage_s2_pristine";

function psql(db: string, sql: string, role: "postgres" | "service_role" = "postgres"): string {
  const prefix = role === "service_role" ? "set role service_role;\n" : "";
  return execFileSync("psql", ["-h", SOCKET!, "-U", "postgres", "-d", db, "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1",
    "-v", "VERBOSITY=sqlstate", "-c", `${prefix}${sql}`], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}
const lit = (v: unknown) => (v === null || v === undefined ? "null" : `'${String(v).replaceAll("'", "''")}'`);

/** Client `.rpc` du serveur, sous service_role, réponse façon PostgREST. */
function rpcClient(db: () => string, hook?: (name: string, run: () => Promise<{ data: unknown; error: unknown }>) =>
  Promise<{ data: unknown; error: unknown }>): RpcClient {
  const shapes = new Map<string, boolean>();
  const run = async (name: string, args: Record<string, unknown>) => {
    if (!/^[a-z0-9_]+$/.test(name)) throw new Error("bad function name");
    if (!shapes.has(name)) {
      shapes.set(name, psql(db(), `select bool_or(p.proretset or p.prorettype = 'record'::regtype) from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = ${lit(name)}`) === "t");
    }
    const call = `public.${name}(${Object.entries(args).map(([k, v]) => `${k} => ${lit(v)}`).join(", ")})`;
    const sql = shapes.get(name) ? `select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) from (select * from ${call}) r` : `select to_jsonb(${call})`;
    try {
      const out = psql(db(), sql, "service_role");
      return { data: out === "" ? null : JSON.parse(out), error: null };
    } catch (error) {
      const stderr = String((error as { stderr?: unknown }).stderr ?? "");
      return { data: null, error: { code: /ERROR:\s+([0-9A-Z]{5})/.exec(stderr)?.[1] ?? "XX000", message: "sql error" } };
    }
  };
  return { rpc: (name, args) => (hook ? hook(name, () => run(name, args)) : run(name, args)) };
}

/** Sous-ensemble PostgREST utilisé par supabase-read-model, traduit en SELECT sous service_role. */
function fromClient(db: () => string): Pick<SupabaseClient, "from"> {
  return { from: (table: string) => {
    let cols = "*"; const where: string[] = []; let order = ""; let limit = "";
    const builder = {
      select(c: string) { cols = c; return builder; },
      eq(c: string, v: unknown) { where.push(`${c} = ${lit(v)}`); return builder; },
      not(c: string, _op: "is", _v: null) { where.push(`${c} is not null`); return builder; },
      is(c: string, _v: null) { where.push(`${c} is null`); return builder; },
      gt(c: string, v: unknown) { where.push(`${c} > ${lit(v)}`); return builder; },
      gte(c: string, v: unknown) { where.push(`${c} >= ${lit(v)}`); return builder; },
      in(c: string, vs: unknown[]) { where.push(`${c} in (${vs.map(lit).join(", ")})`); return builder; },
      order(c: string) { order = ` order by ${c}`; return builder; },
      limit(n: number) { limit = ` limit ${Number(n)}`; return builder; },
      then(resolve: (v: { data: unknown; error: unknown }) => unknown, reject: (e: unknown) => unknown) {
        try {
          const sql = `select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (select ${cols} from public.${table}` +
            `${where.length ? ` where ${where.join(" and ")}` : ""}${order}${limit}) t`;
          return Promise.resolve({ data: JSON.parse(psql(db(), sql, "service_role")), error: null }).then(resolve, reject);
        } catch {
          return Promise.resolve({ data: null, error: { message: "query failed" } }).then(resolve, reject);
        }
      },
    };
    return builder;
  } } as unknown as Pick<SupabaseClient, "from">;
}

const hex = () => createHash("sha256").update(randomUUID()).digest("hex");

describe.skipIf(!SOCKET)("S2 — raccordement contre le moteur SQL réel (base jetable)", () => {
  let emulator: BlobsEmulator;
  beforeAll(async () => { emulator = await startBlobsEmulator("atomic"); });
  afterAll(async () => { await emulator.stop(); });

  function bench() {
    const name = `s2i_${randomUUID().replaceAll("-", "")}`;
    psql("postgres", `create database ${name} template ${PRISTINE}`);
    let current = name;
    const db = () => current;
    const store = emulator.store(`sqlint-${randomUUID()}`) as unknown as JournalStore;
    const calls: string[] = [];
    let interceptor: ((name: string, run: () => Promise<{ data: unknown; error: unknown }>) =>
      Promise<{ data: unknown; error: unknown }>) | null = null;
    const client = rpcClient(db, (fn, run) => { calls.push(fn); return interceptor ? interceptor(fn, run) : run(); });
    const deps: KeyConsumptionDeps = { store, engine: supabasePremiumEngine(client), now: () => new Date() };
    const gate: JournalGate = { deps, trafficAllowed: () => true, activated: async () => true };
    const q = (sql: string) => psql(db(), sql);
    return {
      db, store, client, deps, gate, q, calls,
      intercept(fn: typeof interceptor) { interceptor = fn; },
      owner: () => q("select s2_bench.owner_id()"),
      free: (o: string) => q(`select s2_bench.free('${o}')`),
      key: (h: string) => q(`select s2_bench.key_id('${h}')`),
      snapshot() { const snap = `${name}_snap_${randomUUID().slice(0, 8)}`; psql("postgres", `create database ${snap} template ${current}`); return snap; },
      /** Restauration de Supabase : la base revient à l'instantané, les écritures postérieures sont perdues. */
      restore(snap: string) { const next = `${name}_r_${randomUUID().slice(0, 8)}`; psql("postgres", `create database ${next} template ${snap}`); current = next; },
      claim: async (eid: string) => decodeClaim((await readStrong(store, claimKeyPath(eid)))!.data),
      routine: () => recoverJournal(deps, recentDays(new Date(), 35)),
      /** Rejeu opérateur réel du registre des suppressions : la base reconnaît l'incident comme ouvert. */
      openRecovery: (incident: string) => { q(`select s2_bench.open_recovery('${incident}')`); return incident; },
      closeRecovery: (incident: string) => q(`select s2_bench.close_recovery('${incident}')`),
      incident(deleted: string[] = []) {
        const incident = this.openRecovery(randomUUID());
        return recoverJournal(deps, recentDays(new Date(), 35),
          { kind: "incident", incident, deletedMemorials: new Set(deleted) } satisfies RecoveryMode);
      },
    };
  }

  it("activation : preuve durable AVANT le moteur, identité acceptée, date du moteur à la microseconde, rejeu sans double droit", async () => {
    const b = bench();
    const o = b.owner(); const h = hex(); const e = b.key(h);
    const request: KeyRequest = { entitlementId: e, keyHash: h, ownerId: o,
      target: { type: "activate", memorialType: "person", skinId: "intemporel", skinVariant: "light" } };
    const seenBeforeEngine: string[] = [];
    b.intercept(async (fn, run) => {
      if (fn === "consume_activation_key_v2") seenBeforeEngine.push((await b.claim(e)).state);
      return run();
    });
    const status = await consumeKeyWithJournal(b.deps, request);
    expect(seenBeforeEngine).toEqual(["pending"]);
    const op = keyOperationId(request);
    expect(status).toMatchObject({ status: "confirmed", memorialId: activationMemorialId(op) });
    const dbAt = b.q(`select to_jsonb(consumed_at) #>> '{}' from public.read_entitlement_journal_state_v1('${e}')`);
    const claim = await b.claim(e);
    expect(claim).toMatchObject({ state: "consumed", operationId: op });
    expect((claim as { outcome: { at: string } }).outcome.at).toBe(canonicalTimestamp(dbAt));
    expect(canonicalTimestamp(dbAt)).toMatch(/\.\d{6}Z$/);
    expect(b.q(`select status || ':' || access_level from memorials where id = '${activationMemorialId(op)}'`)).toBe("draft:complet");
    expect(await consumeKeyWithJournal(b.deps, request)).toEqual(status);
    expect(b.q(`select count(*) from memorials where entitlement_id = '${e}'`)).toBe("1");
    expect((await b.routine()).anomalies).toEqual([]);
  });

  /** Un cadeau émis comme en production : porte HH1 fermée, journal d'abord. */
  async function gift(b: ReturnType<typeof bench>) {
    const keyHash = hex();
    const operationId = randomUUID();
    const status = await issueGift(b.deps, { operationId, adminUserId: randomUUID(), offerId: "intemporel", keyHash });
    if (status.status !== "issued") throw new Error(status.status);
    const use = (hash = keyHash, ownerId = b.owner()): KeyRequest => ({ entitlementId: status.giftId, keyHash: hash, ownerId,
      target: { type: "activate", memorialType: "person", skinId: "intemporel", skinVariant: "light" } });
    return { id: status.giftId, operationId, keyHash, expiresAt: status.expiresAt, use };
  }
  const change = (b: ReturnType<typeof bench>, giftId: string, nextKeyHash: string | null) =>
    changeGift(b.deps, { giftId, adminOp: randomUUID(), adminUserId: randomUUID(), nextKeyHash });
  const SALES = "select coalesce((select jsonb_agg(o order by id) from commerce_orders o)::text, '') || coalesce((select jsonb_agg(p order by id) from commerce_payments p)::text, '')";
  const giftFacts = (b: ReturnType<typeof bench>, ids: string[]) => b.q(`select jsonb_agg(jsonb_build_object('id', r.id, 'issued', r.issued_at,
    'expires', r.expires_at, 'hash', r.current_hash, 'state', r.state, 'status', e.status, 'key', e.activation_key_hash, 'used', e.redeemed_at) order by r.id)
    from heritage_hh1.rights r join entitlements e on e.id = r.id where r.id in (${ids.map((id) => `'${id}'`).join(", ")})`);

  it("cadeau : porte HH1 fermée, émis, utilisé et journalisé, sans vente ; clé perdue remplacée, cadeau révoqué", async () => {
    const b = bench();
    expect(b.q("select enabled from heritage_hh1.gate")).toBe("f");
    const before = b.q(SALES);
    expect(before).toContain("amount_cents");
    const gifts = new SupabaseAdminGiftRepository(b.client as SupabaseClient);

    const used = await gift(b);
    const status = await consumeKeyWithJournal(b.deps, used.use());
    expect(status.status).toBe("confirmed");
    expect((await consumeKeyWithJournal(b.deps, used.use())).status).toBe("blocked");
    expect(await change(b, used.id, hex())).toEqual({ status: "refused", reason: "not_available" });
    expect(await change(b, used.id, null)).toEqual({ status: "refused", reason: "not_available" });

    const lost = await gift(b);
    const next = hex();
    expect(await change(b, lost.id, next)).toEqual({ status: "applied" });
    expect(await consumeKeyWithJournal(b.deps, lost.use())).toEqual({ status: "refused", reason: "activation_key_superseded" });
    expect((await consumeKeyWithJournal(b.deps, lost.use(next))).status).toBe("confirmed");

    const revoked = await gift(b);
    expect(await change(b, revoked.id, null)).toEqual({ status: "applied" });
    expect(await change(b, revoked.id, null)).toEqual({ status: "applied" });
    expect(await consumeKeyWithJournal(b.deps, revoked.use())).toEqual({ status: "refused", reason: "entitlement_not_available:revoked" });
    expect(b.q(`select string_agg(action, ',' order by created_at) from admin_audit_events where target_id = '${revoked.id}'`))
      .toBe("premium_gift.created,entitlement.revoked");

    const kept = await gift(b);
    expect(await gifts.isManagedRight(kept.id)).toBe(true);
    expect(await gifts.findPage(1)).toMatchObject({ open: true, created: 4, used: 2, available: 1, revoked: 1 });
    expect((await b.routine()).anomalies).toEqual([]);
    expect(b.q(SALES)).toBe(before);
    // Une clé qui n'est pas un cadeau ne passe jamais par ce chemin.
    expect(await change(b, b.key(hex()), hex())).toEqual({ status: "refused", reason: "not_found" });
  });

  it("cadeau : restauration d'une base antérieure — émissions, remplacements, révocations et utilisations restitués à l'identique", async () => {
    const b = bench();
    const families = [b.owner(), b.owner()]; // présentes dans la base restaurée
    const pre = b.snapshot();
    const sales = b.q(SALES);
    const [untouched, used, rekeyed, rekeyedUsed, revoked, late] = [await gift(b), await gift(b), await gift(b), await gift(b), await gift(b), await gift(b)];
    const [k1, k2, k3] = [hex(), hex(), hex()];
    await change(b, rekeyed.id, k1);
    await change(b, rekeyedUsed.id, k2);
    await change(b, revoked.id, null);
    await change(b, late.id, k3);
    const outcomes = [await consumeKeyWithJournal(b.deps, used.use(used.keyHash, families[0])),
      await consumeKeyWithJournal(b.deps, rekeyedUsed.use(k2, families[1]))];
    expect(outcomes.map((o) => o.status)).toEqual(["confirmed", "confirmed"]);
    const ids = [untouched, used, rekeyed, rekeyedUsed, revoked, late].map((g) => g.id);
    const facts = giftFacts(b, ids);

    b.restore(pre);
    expect(b.q(`select count(*) from entitlements where id in (${ids.map((id) => `'${id}'`).join(", ")})`)).toBe("0");
    // En fonctionnement normal : signalé, jamais recréé en silence.
    const routine = await b.routine();
    expect(routine.restored).toEqual([]);
    expect(routine.anomalies.filter((a) => a.path.startsWith("gift-intent/"))).toHaveLength(6);

    const mode = { kind: "incident" as const, incident: randomUUID(), deletedMemorials: new Set<string>() };
    // Identifiant fictif, base non rejouée : aucun cadeau recréé, tout reste à reprendre, rien n'est tenu pour fait.
    const forged = await recoverJournal(b.deps, recentDays(new Date(), 35), { ...mode, incident: randomUUID() });
    expect(forged.restored).toEqual([]);
    expect(forged.unresolved.filter((path) => path.startsWith("gift-intent/"))).toHaveLength(6);
    expect(b.q(`select count(*) from entitlements where id in (${ids.map((id) => `'${id}'`).join(", ")})`)).toBe("0");

    b.openRecovery(mode.incident);
    const full = await recoverJournalFull(b.deps, mode, { pageSize: 3 });
    expect(full).toMatchObject({ complete: true, report: { anomalies: [], unresolved: [] } });
    expect(giftFacts(b, ids)).toBe(facts);
    expect(b.q(`select count(*) from admin_audit_events where action = 'premium_gift.created' and context->>'recovery_incident' = '${mode.incident}'`)).toBe("6");
    // Les anciennes clés restent refusées, la clé remplaçante fonctionne, le cadeau révoqué reste révoqué.
    expect((await consumeKeyWithJournal(b.deps, rekeyed.use())).status).toBe("refused");
    expect((await consumeKeyWithJournal(b.deps, rekeyed.use(k1))).status).toBe("confirmed");
    expect((await consumeKeyWithJournal(b.deps, untouched.use())).status).toBe("confirmed");
    expect((await consumeKeyWithJournal(b.deps, revoked.use())).status).toBe("refused");
    expect((await consumeKeyWithJournal(b.deps, used.use())).status).toBe("blocked");
    const again = await b.incident();
    expect(again).toMatchObject({ restored: [], anomalies: [] });
    expect(b.q(SALES)).toBe(sales);

    // Clé remplacée puis expirée avant la restauration : l'état journalisé revient, sans prolongation.
    b.restore(pre);
    b.openRecovery(mode.incident);
    expect(await b.deps.engine.issueGift(decodeGiftIntent((await readStrong(b.store, giftIntentPath(late.operationId)))!.data), 1,
      { at: "2024-01-01T10:00:00.000000Z", incident: mode.incident })).toMatchObject({ expiresAt: "2025-01-01T10:00:00.000000Z" });
    expect(await b.deps.engine.mutateKey(late.id, randomUUID(), late.keyHash, k3)).toBe("not_available");
    expect(await b.deps.engine.mutateKey(late.id, randomUUID(), late.keyHash, k3, mode.incident)).toBe("replaced");
    expect(b.q(`select current_hash || ' ' || (expires_at at time zone 'UTC')::date from heritage_hh1.rights where id = '${late.id}'`)).toBe(`${k3} 2025-01-01`);
    // Incident libéré : le même identifiant ne permet plus rien.
    expect(b.closeRecovery(mode.incident)).toBe("t");
    await expect(b.deps.engine.mutateKey(late.id, randomUUID(), k3, hex(), mode.incident)).rejects.toThrow();
  }, 20_000); // deux restaurations réelles de la base

  it("cadeau : réponses perdues et demandes simultanées — un seul cadeau, une seule clé valable", async () => {
    const b = bench();
    let lose = "admin_gift_issue_v2";
    b.intercept(async (fn, run) => {
      const result = await run();
      if (fn !== lose) return result;
      lose = "";
      return { data: null, error: { code: "08006", message: "lost" } };
    });
    const request = { operationId: randomUUID(), adminUserId: randomUUID(), offerId: "intemporel" };
    expect(await issueGift(b.deps, { ...request, keyHash: hex() })).toEqual({ status: "verifying" });
    const [first, second] = await Promise.all([issueGift(b.deps, { ...request, keyHash: hex() }), issueGift(b.deps, { ...request, keyHash: hex() })]);
    expect(first).toEqual(second);
    expect(b.q("select count(*) from heritage_hh1.rights where origin = 'heritage_gift'")).toBe("1");
    const { giftId } = first as { giftId: string };

    // Remplacement appliqué, réponse perdue : l'action suivante termine la première.
    lose = "admin_premium_key_change_v1";
    expect(await change(b, giftId, hex())).toEqual({ status: "verifying" });
    expect(await b.claim(giftId)).toMatchObject({ state: "maintenance" });
    const last = hex();
    expect(await change(b, giftId, last)).toEqual({ status: "applied" });
    expect(b.q(`select activation_key_hash from entitlements where id = '${giftId}'`)).toBe(last);
    expect((await b.routine()).anomalies).toEqual([]);
  });

  it("conversion : réponse perdue après validation SQL, reprise confirmée, un seul événement d'accès", async () => {
    const b = bench();
    const o = b.owner(); const m = b.free(o); const h = hex(); const e = b.key(h);
    const request: KeyRequest = { entitlementId: e, keyHash: h, ownerId: o, target: { type: "convert", memorialId: m } };
    let lose = true;
    b.intercept(async (fn, run) => {
      const result = await run();
      if (fn === "consume_activation_key_v2" && lose) { lose = false; return { data: null, error: { code: "08006", message: "lost" } }; }
      return result;
    });
    const first = await consumeKeyWithJournal(b.deps, request);
    expect(["verifying", "confirmed"]).toContain(first.status);
    expect(await consumeKeyWithJournal(b.deps, request)).toMatchObject({ status: "confirmed", memorialId: m });
    expect(b.q(`select count(*) from memorial_access_events where memorial_id = '${m}' and event = 'access.upgraded'`)).toBe("1");
    expect(b.q(`select access_level from memorials where id = '${m}'`)).toBe("complet");
  });

  it("neutralisation : remplacement admin journalisé, l'ancienne clé ne consomme plus, la nouvelle oui ; révocation", async () => {
    const b = bench();
    const admin = randomUUID();
    const o = b.owner(); const m = b.free(o); const h1 = hex(); const h2 = hex(); const e = b.key(h1);
    const repo = journaledAdminEntitlementRepository({} as AdminEntitlementRepository, b.gate);
    expect(await repo.mutateActivationKey({ entitlementId: e, nextActivationKeyHash: h2, adminAuthUserId: admin }))
      .toEqual({ status: "replaced" });
    expect(b.q(`select activation_key_hash from entitlements where id = '${e}'`)).toBe(h2);
    expect(b.q(`select count(*) from admin_audit_events where target_id = '${e}'`)).toBe("1");
    expect(await b.claim(e)).toMatchObject({ state: "rekeyed", keyHash: h2 });
    const old = await consumeKeyWithJournal(b.deps, { entitlementId: e, keyHash: h1, ownerId: o, target: { type: "convert", memorialId: m } });
    expect(old.status === "refused" || old.status === "blocked").toBe(true);
    expect(b.q(`select status from entitlements where id = '${e}'`)).toBe("available");
    expect(await consumeKeyWithJournal(b.deps, { entitlementId: e, keyHash: h2, ownerId: o, target: { type: "convert", memorialId: m } }))
      .toMatchObject({ status: "confirmed" });

    const e2 = b.key(hex());
    expect(await repo.revokeEntitlement({ entitlementId: e2, adminAuthUserId: admin })).toEqual({ status: "revoked" });
    expect(await repo.revokeEntitlement({ entitlementId: e2, adminAuthUserId: admin })).toEqual({ status: "revoked" });
    expect(b.q(`select status from entitlements where id = '${e2}'`)).toBe("revoked");
  });

  it("restauration de Supabase : reprise sur incident, consommation et échéance restituées à la microseconde, aucun faux divergent", async () => {
    const b = bench();
    const o = b.owner(); const m = b.free(o); const h = hex(); const e = b.key(h);
    const pre = b.snapshot();
    const request: KeyRequest = { entitlementId: e, keyHash: h, ownerId: o, target: { type: "convert", memorialId: m } };
    const confirmed = await consumeKeyWithJournal(b.deps, request);
    expect(confirmed).toMatchObject({ status: "confirmed" });
    const at = (confirmed as { at: string }).at;
    const term = { firstPublishedAt: "2025-03-01T08:09:10.123456Z", completeStartedAt: "2025-03-01T08:09:10.123456Z",
      completeUntil: "2035-03-01T08:09:10.123456Z" };
    expect(await journalTerm(b.store, m, term, new Date())).not.toBe("divergent");

    b.restore(pre);
    expect(b.q(`select status from entitlements where id = '${e}'`)).toBe("available");
    const report = await b.incident();
    expect(report.anomalies).toEqual([]);
    expect(report.restored).toEqual(expect.arrayContaining([claimKeyPath(e), `${termPath(m)}#term`]));
    expect(canonicalTimestamp(b.q(`select to_jsonb(consumed_at) #>> '{}' from public.read_entitlement_journal_state_v1('${e}')`))).toBe(at);
    expect(b.q(`select count(*) from memorial_access_events where memorial_id = '${m}' and event = 'restored_from_journal'`)).not.toBe("0");
    const row = JSON.parse(b.q(`select to_jsonb(t) from (select first_published_at, complete_started_at, complete_until, status
      from memorials where id = '${m}') t`));
    expect([canonicalTimestamp(row.first_published_at), canonicalTimestamp(row.complete_started_at), canonicalTimestamp(row.complete_until)])
      .toEqual([term.firstPublishedAt, term.completeStartedAt, term.completeUntil]);
    expect(row.status).toBe("draft"); // restitution sans republication
    const again = await b.incident();
    expect(again.anomalies).toEqual([]);
    expect(again.restored).toEqual([]);
    expect((await b.routine()).anomalies).toEqual([]);
  });

  it("registre des suppressions : un hommage supprimé définitivement n'est jamais recréé ni reconsommé", async () => {
    const b = bench();
    const o = b.owner(); const h = hex(); const e = b.key(h);
    const pre = b.snapshot();
    const request: KeyRequest = { entitlementId: e, keyHash: h, ownerId: o,
      target: { type: "activate", memorialType: "person", skinId: "intemporel", skinVariant: "light" } };
    const status = await consumeKeyWithJournal(b.deps, request);
    const m = (status as { memorialId: string }).memorialId;
    b.restore(pre);
    b.q(`select public.replay_memorial_deletion_tombstone_v1('${m}', null, clock_timestamp())`);
    const report = await b.incident([m]);
    expect(report.deleted).toContain(claimKeyPath(e));
    expect(report.restored).toEqual([]);
    expect(b.q(`select count(*) from memorials where id = '${m}'`)).toBe("0");
    expect(b.q(`select status from entitlements where id = '${e}'`)).toBe("available");
  });

  it("QG-QUAL-01 — répétition sur une copie : droits rendus, univers et cadrages conservés (REST-ART-01), production intacte", async () => {
    const b = bench();
    const epoch = randomUUID(); const receiptKey = createHash("sha256").update(epoch).digest();
    // Le banc a déjà rejoué des fermetures : registre remis à neuf, comme une base jamais restaurée.
    b.q(`set session_replication_role = replica; delete from memorial_deletion_operations; delete from memorial_deletion_tombstones; delete from memorial_deletion_recovery_replays;
      update memorial_deletion_register set epoch = '${epoch}', last_rank = 0, last_digest = repeat('0', 64), frozen = false where singleton`);
    const o = b.owner();
    // Avant la sauvegarde : un hommage dans un univers, cadré, et un hommage qui sera supprimé.
    const artistic = b.free(o); const removed = b.free(o); const convert = hex(); const convertKey = b.key(convert); const activate = hex(); const activateKey = b.key(activate);
    b.q(`update memorials set skin_id = 'epure', artistic_universe = 'juif' where id = '${artistic}';
      update memorial_drafts set content = '{"hero":{"photo":{"mediaId":"m","crops":{"epure":{"x":0.2,"y":0.3,"zoom":1.4}}}}}' where memorial_id = '${artistic}'`);
    const art = `select m.skin_id || '|' || m.skin_variant || '|' || m.artistic_universe || '|' || (d.content #>> '{hero,photo,crops}') from memorials m join memorial_drafts d on d.memorial_id = m.id where m.id = '${artistic}'`;
    const artBefore = b.q(art);
    const backup = b.snapshot();
    // Après la sauvegarde : le brouillon est publié en gratuit puis converti, un nouvel hommage reçoit
    // un univers, un autre est supprimé définitivement.
    const converted = await consumeKeyWithJournal(b.deps, { entitlementId: convertKey, keyHash: convert, ownerId: o, target: { type: "convert", memorialId: artistic } });
    const created = await consumeKeyWithJournal(b.deps, { entitlementId: activateKey, keyHash: activate, ownerId: o,
      target: { type: "activate", memorialType: "person", skinId: "intemporel", skinVariant: "light" } });
    expect([converted.status, created.status]).toEqual(["confirmed", "confirmed"]);
    const late = (created as { memorialId: string }).memorialId;
    b.q(`update memorials set artistic_universe = 'africain' where id = '${late}'`);
    const term = { firstPublishedAt: "2026-12-20T08:09:10.123456Z", completeStartedAt: "2026-12-21T09:10:11.654321Z", completeUntil: "2036-12-21T09:10:11.654321Z" };
    expect(await journalTerm(b.store, artistic, term, new Date())).not.toBe("divergent");
    const envelope = sealDeletionReceipt(receiptKey, epoch, { id: randomUUID(), memorialId: removed, slug: null, deletedAt: "2026-12-20T10:00:00.000Z", rank: 1,
      previousDigest: emptyDeletionDigest, videoRefs: [] });
    const source = { journal: b.store, epoch, receiptKey: receiptKey.toString("hex"), register: { read: async (_e: string, rank: number) => (rank === 1 ? envelope : null) } };
    const everything = async () => { const keys = (await b.store.list({ prefix: "" })).blobs.map(({ key }) => key).sort();
      return JSON.stringify(await Promise.all(keys.map(async (key) => [key, (await readStrong(b.store, key))!.data]))); };
    const rows = () => b.q("select md5(string_agg(t::text, ',' order by t::text)) from (select to_jsonb(m) t from memorials m union all select to_jsonb(e) from entitlements e union all select to_jsonb(r) from memorial_deletion_register r) x");
    const [journalBefore, rowsBefore] = [await everything(), rows()];

    const rehearsal = await prepareRehearsal(source, "https://abcdefghijklmnopqrst.supabase.co");
    // Collé par erreur en production : arrêt, aucun gel.
    expect(() => b.q(replaySql(rehearsal))).toThrow();
    expect(rows()).toBe(rowsBefore);

    const production = b.db();
    b.restore(backup);
    expect(b.q(`select count(*) from memorials where id = '${late}'`)).toBe("0");
    b.q(`insert into storage.buckets (id, name, public) values ('${rehearsal.marker}', '${rehearsal.marker}', false)`);
    expect(b.q(replaySql(rehearsal))).toBe("OK — registre des suppressions rejoué sur la copie, 1 reçu(s)");
    const run = await recoverCopy(rehearsal, b.deps.engine, source.receiptKey);
    expect(run.report.anomalies).toEqual([]);
    expect(rehearsalSummary(rehearsal, run)).toMatchObject({ reussie: true, suppressions_rejouees: 1, droits_rendus: { cles: 2 }, anomalies: 0, non_resolues: 0 });
    // Droits : mêmes dates qu'en production. Identité, ambiance et cadrages : intacts.
    for (const [key, status] of [[convertKey, converted], [activateKey, created]] as const) {
      expect(canonicalTimestamp(b.q(`select to_jsonb(consumed_at) #>> '{}' from public.read_entitlement_journal_state_v1('${key}')`))).toBe((status as { at: string }).at);
    }
    expect(b.q(art)).toBe(artBefore);
    const dates = JSON.parse(b.q(`select to_jsonb(t) from (select access_level, status, first_published_at, complete_started_at, complete_until from memorials where id = '${artistic}') t`));
    expect([dates.access_level, dates.status, ...[dates.first_published_at, dates.complete_started_at, dates.complete_until].map(canonicalTimestamp)])
      .toEqual(["complet", "draft", term.firstPublishedAt, term.completeStartedAt, term.completeUntil]);
    expect(b.q(`select status || '|' || (permanently_deleted_at is not null) from memorials where id = '${removed}'`)).toBe("archived|true");
    // Limite connue : l'hommage créé après la sauvegarde revient avec son droit et sa collection, sans univers ni contenu.
    expect(b.q(`select skin_id || '|' || access_level || '|' || coalesce(artistic_universe, 'universel') || '|' || status from memorials where id = '${late}'`)).toBe("intemporel|complet|universel|draft");
    // La production, sa base comme son journal, n'a rien reçu.
    expect(await everything()).toBe(journalBefore);
    expect(psql(production, "select frozen from memorial_deletion_register")).toBe("f");
  });

  it("attribution Stripe : relue puis journalisée à la microseconde ; après restauration, restituée datée", async () => {
    const b = bench();
    const o = b.owner(); const m = b.free(o);
    const pre = b.snapshot();
    const session = `cs_test_${randomUUID().replaceAll("-", "")}`;
    b.q(`select outcome from public.upgrade_memorial_access_v1('${m}', '${o}', 'direct_payment', 'stripe:${session}')`);
    const anomalies: string[] = [];
    const after = stripeGrantJournal(b.gate, async (path) => { anomalies.push(path); });
    expect(await after(session)).toBe(true);
    expect(await after("cs_test_absent")).toBe(false);
    const grant = decodeGrant((await readStrong(b.store, grantPath("direct_payment", `stripe:${session}`)))!.data);
    const dbAt = b.q(`select to_jsonb(created_at) #>> '{}' from memorial_access_events where external_reference = 'stripe:${session}'`);
    expect(grant).toMatchObject({ memorialId: m, ownerId: o, at: canonicalTimestamp(dbAt) });

    b.restore(pre);
    const report = await b.incident();
    expect(report.anomalies).toEqual([]);
    expect(report.restored).toContain(grantPath("direct_payment", `stripe:${session}`));
    expect(canonicalTimestamp(b.q(`select to_jsonb(at) #>> '{}' from public.read_premium_access_event_v1('direct_payment', 'stripe:${session}')`)))
      .toBe(canonicalTimestamp(dbAt));
    expect(b.q(`select access_level from memorials where id = '${m}'`)).toBe("complet");
    expect(anomalies).toEqual([]);
  });

  /** Verdicts ECHEC de la requête de recette R-2, exécutée telle quelle. */
  const r2Failures = (q: (sql: string) => string) =>
    q(readFileSync("supabase/verifications/chef10_r2_qualification_croisee.sql", "utf8")).split("\n")
      .filter((line) => line.endsWith("|ECHEC")).map((line) => /\|(A\d+) /.exec(line)?.[1]).sort();

  it("R-1 — droit créé sans clé : clé posée par l'administration, auditée, consommée ; restituée après restauration", async () => {
    const b = bench();
    const o = b.owner(); const m = b.free(o);
    const e = b.q(`insert into public.entitlements (source, external_order_id, offer_id, access_level)
      values ('direct', 'recette-r1', 'intemporel', 'complet') returning id`);
    const pre = b.snapshot();
    const repo = journaledAdminEntitlementRepository({} as AdminEntitlementRepository, b.gate);
    const replaced = await replaceEntitlementActivationKeyAsAdmin({ adminEntitlementRepository: repo },
      { entitlementId: e, adminAuthUserId: randomUUID() });
    if (replaced.status !== "replaced") throw new Error(replaced.status);
    const parsed = parseActivationKey(replaced.rawActivationKey);
    if (!parsed.ok) throw new Error("unreadable generated key");
    const h = hashActivationKey(parsed.key);
    expect(b.q(`select activation_key_hash from entitlements where id = '${e}'`)).toBe(h);
    expect(b.q(`select action || ':' || (context->>'had_activation_key') from admin_audit_events where target_id = '${e}'`))
      .toBe("activation_key.replaced:false");
    const consumed = await consumeKeyWithJournal(b.deps, { entitlementId: e, keyHash: h, ownerId: o, target: { type: "convert", memorialId: m } });
    expect(consumed).toMatchObject({ status: "confirmed", memorialId: m });

    b.restore(pre); // la base revient au droit SANS clé
    const report = await b.incident();
    expect(report.anomalies).toEqual([]);
    expect(report.restored).toContain(claimKeyPath(e));
    expect(canonicalTimestamp(b.q(`select to_jsonb(consumed_at) #>> '{}' from public.read_entitlement_journal_state_v1('${e}')`)))
      .toBe((consumed as { at: string }).at);
    expect(r2Failures(b.q)).toEqual([]);
  });

  it("R-2 — croisement paiement / clé, dans les deux ordres : une seule attribution, clé et paiement jamais perdus", async () => {
    const b = bench();
    const o = b.owner(); const paidFirst = b.free(o); const keyFirst = b.free(o); const heldTarget = b.free(o);
    const after = stripeGrantJournal(b.gate, async (path) => { throw new Error(path); });
    const pay = (m: string, ref: string) => b.q(`select s2_bench.paid_order('${o}', '${m}', '${ref}', 0, 0)`);
    const decide = (order: string) => b.q(`select public.commerce_decide_grant_v1('${order}', true, null, 'normal', 'r2', null)`);
    const upgrades = (m: string) => b.q(`select count(*) from memorial_access_events where memorial_id = '${m}' and event = 'access.upgraded'`);
    const convert = (e: string, h: string, m: string) => consumeKeyWithJournal(b.deps,
      { entitlementId: e, keyHash: h, ownerId: o, target: { type: "convert", memorialId: m } });

    // Paiement d'abord (notification rejouée) ; la clé est refusée, reste disponible, puis sert ailleurs.
    const order = pay(paidFirst, "R2PaidFirst");
    expect([decide(order), await after("cs_test_R2PaidFirst")]).toEqual(["granted", true]);
    expect([decide(order), await after("cs_test_R2PaidFirst")]).toEqual(["granted", true]);
    const h = hex(); const e = b.key(h);
    expect(await convert(e, h, paidFirst)).toEqual({ status: "refused", reason: "target_already_complete" });
    expect(b.q(`select status from entitlements where id = '${e}'`)).toBe("available");
    expect(await convert(e, h, keyFirst)).toMatchObject({ status: "confirmed", memorialId: keyFirst });

    // Clé d'abord : le paiement tardif est refusé en doublon, tracé, sans seconde attribution ni entrée de journal.
    const at = b.q(`select access_level_changed_at from memorials where id = '${keyFirst}'`);
    const late = pay(keyFirst, "R2Late");
    expect(decide(late)).toBe("refused_duplicate");
    expect(await after("cs_test_R2Late")).toBe(false);
    expect(await readStrong(b.store, grantPath("direct_payment", "stripe:cs_test_R2Late"))).toBeNull();
    expect(b.q(`select incident_type from commerce_incidents where order_id = '${late}'`)).toBe("duplicate_payment");
    expect(b.q(`select access_level_changed_at from memorials where id = '${keyFirst}'`)).toBe(at);

    // Clé gérée HH1 après paiement : retenue (jamais une seconde attribution).
    decide(pay(heldTarget, "R2Held"));
    const managedHash = hex();
    const managed = b.q(`select s2_bench.key_id('${managedHash}', true, clock_timestamp() + interval '1 day')`);
    expect(await convert(managed, managedHash, heldTarget)).toMatchObject({ status: "held" });
    expect([paidFirst, keyFirst, heldTarget].map(upgrades)).toEqual(["1", "1", "1"]);
    expect(r2Failures(b.q)).toEqual([]);

    // La requête de recette détecte réellement une double attribution et une commande sans preuve.
    b.q(`insert into memorial_access_events (memorial_id, owner_id, event, from_level, to_level, source, external_reference)
      values ('${keyFirst}', '${o}', 'access.upgraded', 'avis', 'complet', 'direct_payment', 'stripe:cs_test_Forged')`);
    expect(r2Failures(b.q)).toEqual(["A1", "A6"]);
  });

  it("S2 final — paiement puis cadeau retenu : la restauration rend chaque preuve dans son rôle d'origine", async () => {
    const b = bench();
    const o = b.owner(); const paid = b.free(o); const pendingOn = b.free(o);
    const pre = b.snapshot();
    const after = stripeGrantJournal(b.gate, async (path) => { throw new Error(path); });
    const pay = async (m: string, ref: string) => {
      b.q(`select outcome from public.upgrade_memorial_access_v1('${m}', '${o}', 'direct_payment', 'stripe:cs_test_${ref}')`);
      expect(await after(`cs_test_${ref}`)).toBe(true);
    };
    const facts = () => b.q(`select jsonb_agg(jsonb_build_array(memorial_id, source, created_at) order by source, memorial_id)
      from memorial_access_events where event = 'access.upgraded' and memorial_id in ('${paid}', '${pendingOn}')`);
    const convert = (id: string, keyHash: string, m: string): KeyRequest =>
      ({ entitlementId: id, keyHash, ownerId: o, target: { type: "convert", memorialId: m } });

    await pay(paid, "Held");
    const held = await gift(b);
    expect((await consumeKeyWithJournal(b.deps, convert(held.id, held.keyHash, paid))).status).toBe("held");
    // Demande interrompue avant le moteur : le cadeau reste réclamé, l'hommage est payé ensuite.
    const interrupted = await gift(b);
    b.intercept(async (fn, run) => fn === "consume_activation_key_v2" ? { data: null, error: { code: "08006", message: "lost" } } : run());
    expect((await consumeKeyWithJournal(b.deps, convert(interrupted.id, interrupted.keyHash, pendingOn))).status).toBe("verifying");
    b.intercept(null);
    await pay(pendingOn, "Pending");
    const before = facts();

    b.restore(pre);
    const incident = b.openRecovery(randomUUID());
    const full = await recoverJournalFull(b.deps, { kind: "incident", incident, deletedMemorials: new Set() }, { pageSize: 2 });
    expect(full).toMatchObject({ complete: true, report: { anomalies: [], unresolved: [] } });
    expect(facts()).toBe(before);
    expect(b.q(`select string_agg(outcome, ',') from heritage_hh1.consumptions where entitlement_id in ('${held.id}', '${interrupted.id}')`)).toBe("held,held");
    expect(await b.incident()).toMatchObject({ restored: [], anomalies: [], unresolved: [] });
  });

  it("R-2 — journal indisponible au retour du paiement : événement non traité, rattrapé par le balayage à la date d'origine, puis restituable", async () => {
    const b = bench();
    const o = b.owner(); const m = b.free(o);
    const pre = b.snapshot();
    const order = b.q(`select s2_bench.paid_order('${o}', '${m}', 'R2Down', 0, 0)`);
    expect(b.q(`select public.commerce_decide_grant_v1('${order}', true, null, 'normal', 'r2', null)`)).toBe("granted");
    const path = grantPath("direct_payment", "stripe:cs_test_R2Down");
    const report = async (p: string) => { throw new Error(p); };
    // Journal hors d'accès, puis écriture en échec : jamais tenu pour prouvé (webhook : 500, repris).
    expect(await stripeGrantJournal({ ...b.gate, deps: null }, report)("cs_test_R2Down")).toBe(false);
    const broken = new Proxy(b.store, { get: (target, key) => {
      const value = Reflect.get(target, key);
      return typeof value === "function" ? async () => { throw new Error("blobs down"); } : value;
    } });
    expect(await stripeGrantJournal({ ...b.gate, deps: { ...b.deps, store: broken } }, report)("cs_test_R2Down")).toBe(false);
    expect(await readStrong(b.store, path)).toBeNull();
    const at = canonicalTimestamp(b.q(`select to_jsonb(created_at) #>> '{}' from memorial_access_events where memorial_id = '${m}' and event = 'access.upgraded'`));

    // Journal revenu : le balayage planifié suffit, sans renvoi de Stripe ; le renvoi ultérieur ne change rien.
    const model = supabasePremiumReadModel({ ...fromClient(b.db), rpc: b.client.rpc } as never);
    const since = new Date(Date.now() - 35 * 86_400_000).toISOString();
    expect((await sweepRecentJournal(b.deps, model, since)).written).toContain(path);
    expect(decodeGrant((await readStrong(b.store, path))!.data).at).toBe(at);
    expect(await stripeGrantJournal(b.gate, report)("cs_test_R2Down")).toBe(true);
    expect((await sweepRecentJournal(b.deps, model, since)).written).toEqual([]);

    b.restore(pre);
    expect((await b.incident()).restored).toContain(path);
    expect(canonicalTimestamp(b.q(`select to_jsonb(created_at) #>> '{}' from memorial_access_events where memorial_id = '${m}' and event = 'access.upgraded'`))).toBe(at);
    expect(b.q(`select count(*) from memorial_access_events where memorial_id = '${m}' and event = 'access.upgraded'`)).toBe("1");
  });

  it("anomalie : incident P1 bloquant via open_premium_journal_anomaly_v1, idempotent, sujet conforme", async () => {
    const b = bench();
    const report = anomalyReporter(b.client, "test");
    const path = `grant/direct_payment/${"f".repeat(64)}`;
    await report(path, "journaled grant differs from the engine");
    await report(path, "journaled grant differs from the engine");
    expect(b.q(`select count(*) || ':' || min(priority) || ':' || bool_and(blocks_new_checkout)::text from commerce_incidents
      where incident_type = 'premium_journal_anomaly' and subject_ref = 'journal:grant:direct_payment:${"f".repeat(64)}'`)).toBe("1:P1:true");
  });

  it("S2-R1 — export initial : legacy, attribution Stripe historique et parcours Etsy sans clé ; restauration", async () => {
    const b = bench();
    const o = b.owner(); const h = hex(); const e = b.key(h);
    const m2 = b.free(o);
    const etsy = b.q("insert into entitlements(access_level, source, offer_id) values ('complet', 'etsy', 'intemporel') returning id");
    const pre = b.snapshot();
    // Droits acquis par les chemins historiques, avant le journal.
    const legacy = await b.client.rpc("redeem_entitlement_with_activation_key", { p_entitlement_id: e, p_expected_key_hash: h,
      p_owner_id: o, p_memorial_type: "person", p_skin_id: "intemporel", p_skin_variant: "light" });
    expect(legacy.error).toBeNull();
    const keyless = await b.client.rpc("redeem_entitlement", { p_entitlement_id: etsy, p_owner_id: o, p_memorial_type: "person",
      p_skin_id: "intemporel", p_skin_variant: "light" });
    expect(keyless.error).toBeNull(); // parcours Etsy historique sans clé : inchangé
    expect(b.q(`select status from entitlements where id = '${etsy}'`)).toBe("redeemed");
    const session = `cs_test_hist${randomUUID().replaceAll("-", "")}`;
    b.q(`select outcome from public.upgrade_memorial_access_v1('${m2}', '${o}', 'direct_payment', 'stripe:${session}')`);
    const grantAt = canonicalTimestamp(b.q(`select to_jsonb(created_at) #>> '{}' from memorial_access_events
      where external_reference = 'stripe:${session}'`));

    const model = supabasePremiumReadModel({ ...fromClient(b.db), rpc: b.client.rpc } as never);
    const exported = await exportInitialJournal(b.deps, model);
    expect(exported.enumerations).toEqual({ keys: "complete", keyless: "complete", grants: "complete", terms: "complete" });
    expect(exported.anomalies).toEqual([]);
    expect(exported.unresolved).toEqual([]);
    expect(exported.succeeded).toBe(true);
    expect(exported.written).toEqual(expect.arrayContaining([claimKeyPath(e), grantPath("direct_payment", `stripe:${session}`)]));
    expect(exported.unrecoverable).toContainEqual({ ref: `entitlement:${etsy}`,
      reason: "redeemed without an activation key: no journal operation, the engine remains the only proof" });
    const grant = decodeGrant((await readStrong(b.store, grantPath("direct_payment", `stripe:${session}`)))!.data);
    expect(grant).toMatchObject({ memorialId: m2, ownerId: o, at: grantAt });
    const deletedTerms = b.q("select id from memorials where permanently_deleted_at is not null and complete_started_at is not null")
      .split("\n").filter(Boolean);
    expect(deletedTerms.length).toBeGreaterThan(0); // fixture Codex : hommage supprimé définitivement, échéance restée en base
    for (const id of deletedTerms) expect(exported.written).not.toContain(termPath(id));
    const claim = await b.claim(e);
    const dbAt = b.q(`select to_jsonb(redeemed_at) #>> '{}' from entitlements where id = '${e}'`);
    expect(claim).toMatchObject({ state: "consumed", legacy: true, request: { target: { type: "activate", skinVariant: "light" } } });
    expect((claim as { outcome: { at: string } }).outcome.at).toBe(canonicalTimestamp(dbAt));
    const again = await exportInitialJournal(b.deps, model);
    expect(again).toMatchObject({ written: [], succeeded: true });
    expect((await b.routine()).anomalies).toEqual([]);

    // Restauration : l'attribution historique est restituée à sa date exacte ; la consommation legacy
    // et le droit sans clé ne sont ni rejoués ni recréés.
    b.restore(pre);
    const report = await b.incident();
    expect(report.anomalies).toEqual([{ path: claimKeyPath(e), reason: "legacy consumption absent in the engine (manual restoration)" }]);
    expect(report.restored).toContain(grantPath("direct_payment", `stripe:${session}`));
    expect(canonicalTimestamp(b.q(`select to_jsonb(at) #>> '{}' from public.read_premium_access_event_v1('direct_payment', 'stripe:${session}')`)))
      .toBe(grantAt);
    expect(b.q(`select status from entitlements where id = '${e}'`)).toBe("available");
    expect(b.q(`select status from entitlements where id = '${etsy}'`)).toBe("available");
  });

  it("S2-R1 — RPC indisponible (migration absente) : export et balayage jamais réussis", async () => {
    const b = bench();
    b.q("drop function public.list_premium_access_events_v1(timestamptz, timestamptz, uuid, integer)");
    const model = supabasePremiumReadModel({ ...fromClient(b.db), rpc: b.client.rpc } as never);
    const exported = await exportInitialJournal(b.deps, model);
    expect(exported).toMatchObject({ succeeded: false, enumerations: { grants: "incomplete" } });
  });
});
