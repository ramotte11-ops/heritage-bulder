import { randomBytes, randomUUID } from "node:crypto";
import Stripe from "stripe";
import { createFamilyCommerce } from "../../../lib/commerce/family/family-commerce";
import { createCheckoutService } from "../../../lib/commerce/stripe/checkout-service";
import { createSupabaseCommerceRepository, type PresentedPrice } from "../../../lib/commerce/stripe/commerce-repository";
import { createPriceManager } from "../../../lib/commerce/pricing/price-manager";
import { createSupabasePriceRegistry } from "../../../lib/commerce/pricing/price-registry";
import type { CommerceCheckoutConfig } from "../../../lib/commerce/stripe/config";
import { FakeStripe } from "../../../lib/commerce/stripe/fake-provider";
import { createPaymentSync } from "../../../lib/commerce/stripe/payment-sync";
import { PaymentProviderError } from "../../../lib/commerce/stripe/provider";
import { runCommerceReconcile, DEFAULT_RECONCILE_LIMITS, type ReconcileLimits } from "../../../lib/commerce/stripe/reconcile";
import { handleStripeWebhook } from "../../../lib/commerce/stripe/webhook";
import { createPsql, createPsqlSupabaseClient } from "./psql-client";

/**
 * 10-C.1-B — recette de bout en bout, SANS Stripe : l'orchestration réelle
 * (service de création, webhook signé, traitement unifié, rapprochement)
 * tourne sur l'adaptateur simulé et sur les VRAIES fonctions SQL de la base
 * jetable. Lancée par scripts/db/commerce-contract.sh ; chaque vérification
 * est imprimée « CHECK<TAB>description<TAB>attendu<TAB>obtenu ».
 *
 * Aucun identifiant, secret ou tarif réel : formes simulées seulement, et un
 * secret de signature tiré au hasard à chaque exécution.
 */

const psql = createPsql(required("COMMERCE_E2E_PSQL"));
const memorials = required("COMMERCE_E2E_MEMORIALS").split(/\s+/).filter(Boolean);
/** 10-C.1-C : un hommage publié gratuit, puis un hommage publié puis retiré. */
const published = (process.env.COMMERCE_E2E_PUBLISHED ?? "").split(/\s+/).filter(Boolean);
const ENV = "test" as const;
const PRICE_ID = "price_SimHeritage";
const PRODUCT_ID = "prod_SimHeritage";
const SECRET = `whsec_${randomBytes(24).toString("hex")}`;
const PREVIOUS_SECRET = `whsec_${randomBytes(24).toString("hex")}`;
const ACTOR = randomUUID();

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing ${name}`);
  return value;
}

const logs: string[] = [];
const consoleLog = console.log;
function check(description: string, expected: string, actual: string): void {
  consoleLog(`CHECK\t${description}\t${expected}\t${actual}`);
}

const nowSec = () => Math.floor(Date.now() / 1000);
const fake = new FakeStripe({ nowSeconds: nowSec() });
fake.addPrice({ id: PRICE_ID, productId: PRODUCT_ID }, "sim_heritage_lookup");
fake.addPrice({ id: "price_SimWrongAmount", productId: PRODUCT_ID, unitAmount: 9_900 }, "sim_wrong_lookup");
const tick = () => fake.setNow(nowSec());

const repository = createSupabaseCommerceRepository(createPsqlSupabaseClient(psql), ENV);
const sync = createPaymentSync({ provider: fake, repository, environment: ENV, now: Date.now });
const config: CommerceCheckoutConfig = {
  environment: ENV,
  restrictedKey: "rk_test_SimulatedOnly0000",
  productId: PRODUCT_ID,
  // 10-C.2 — le pointeur désigne le prix courant ; le montant vient du registre.
  pointerLookupKey: "sim_heritage_lookup",
  siteOrigin: "https://heritage.test",
};
const checkout = createCheckoutService({ config, provider: fake, repository, sync });

const q = (sql: string) => psql.query(sql);
const svc = (sql: string) => psql.service(sql);

let memorialIndex = 0;
function nextMemorial(): string {
  const id = memorials[memorialIndex];
  memorialIndex += 1;
  if (!id) throw new Error("not enough e2e memorials");
  return id;
}
async function ownerOf(memorial: string): Promise<string> {
  return q(`select owner_id from memorials where id='${memorial}';`);
}
/** 10-C.2 — ce que la famille VOIT avant de choisir : le tarif applicable lu en base. */
async function seen(owner: string, memorial: string): Promise<PresentedPrice | null> {
  const quote = await repository.readFamilyQuote(owner, memorial).catch(() => null);
  return quote?.applicable ? { version: quote.applicable.version, amountCents: quote.applicable.amountCents } : null;
}
async function startInput(memorial: string, owner?: string) {
  const ownerId = owner ?? (await ownerOf(memorial));
  return { ownerId, memorialId: memorial, presented: await seen(ownerId, memorial) };
}
async function start(memorial: string) {
  tick();
  return checkout.startCheckout(await startInput(memorial));
}

/**
 * 10-C.2 — amorçage du registre tarifaire par le parcours réel : adoption du
 * prix que le pointeur désigne, vérification chez le Stripe simulé,
 * confirmation explicite, activation. Aucune vérification comptée ici (les
 * 86 de cette recette restent les mêmes) ; la recette C2 dédiée le prouve.
 */
async function bootstrapPriceRegistry(): Promise<void> {
  const manager = createPriceManager({
    registry: createSupabasePriceRegistry(createPsqlSupabaseClient(psql), ENV),
    provider: fake, environment: ENV, productId: PRODUCT_ID, pointerLookupKey: "sim_heritage_lookup",
  });
  const allow = async () => true;
  const prepared = await manager.prepare(ACTOR, { requestId: randomUUID(), source: "adopt" }, allow);
  if (prepared.status !== "ok" || prepared.change.confirmation === null) throw new Error(`registry bootstrap: ${JSON.stringify(prepared)}`);
  const activated = await manager.activate(ACTOR, prepared.change.versionId, prepared.change.confirmation, allow);
  if (activated.status !== "ok" || activated.change.state !== "active") throw new Error(`registry bootstrap: ${JSON.stringify(activated)}`);
  consoleLog(`INFO\tregistre amorcé : ${activated.change.versionKey} ${activated.change.amountCents}`);
}
async function orderOf(memorial: string): Promise<string> {
  return q(`select id from commerce_orders where memorial_id='${memorial}' order by created_at desc limit 1;`);
}
async function sessionOf(order: string): Promise<string> {
  return q(`select coalesce(checkout_session_id,'-') from commerce_orders where id='${order}';`);
}
async function state(order: string): Promise<string> {
  return q(`select payment_state||'|'||grant_state||'|'||financial_state from commerce_orders where id='${order}';`);
}
async function access(memorial: string): Promise<string> {
  return q(`select access_level||'|'||(permanently_deleted_at is not null) from memorials where id='${memorial}';`);
}
async function incident(order: string, type: string): Promise<string> {
  return q(`select coalesce(string_agg(priority||':'||state||':'||recommended_action, ',' order by created_at),'-') from commerce_incidents where order_id='${order}' and incident_type='${type}';`);
}
const INTERVAL_SECONDS: Record<string, number> = { "3 minutes": 180, "3 hours": 10_800, "1 day": 86_400 };
/**
 * Recule l'horloge d'une commande ET, chez le Stripe simulé, la date de
 * création de ses sessions : les deux vieillissent ensemble, comme en réalité
 * (l'inventaire R3 ne lit pas les 5 dernières minutes).
 */
async function shift(order: string, interval: string): Promise<void> {
  const seconds = INTERVAL_SECONDS[interval];
  if (seconds === undefined) throw new Error(`unknown interval ${interval}`);
  for (const id of fake.sessionIds()) {
    const session = fake.session(id);
    if (session.clientReferenceId === order || session.metadata.heritage_order_id === order) fake.backdate(id, seconds);
  }
  await shiftOrderOnly(order, interval);
}
async function shiftOrderOnly(order: string, interval: string): Promise<void> {
  await q(`set session_replication_role = replica;
    update commerce_orders set create_started_at = create_started_at - interval '${interval}',
      last_create_attempt_at = last_create_attempt_at - interval '${interval}', replay_deadline = replay_deadline - interval '${interval}',
      requested_expires_at = requested_expires_at - interval '${interval}', session_expires_at = session_expires_at - interval '${interval}',
      created_at = created_at - interval '${interval}', next_reconcile_at = next_reconcile_at - interval '${interval}'
     where id = '${order}';`);
}
/**
 * 10-C.1-I — contrat Chef 11 intégré (11-E.3-B.5/B.6). L'opération historique
 * `confirm` est refusée. `prepare` = préparation durable (ÉTAT B : hommage
 * masqué, pierre tombale, `permanently_deleted_at`) ; `finalize` = reçu du
 * registre indépendant réclamé, scellé, vérifié, puis finalisation ; `close` =
 * les deux, par la fixture du Chef 11 (fonctions réelles du registre).
 */
const REGISTER_EPOCH = "9b1df332-5e14-4bf1-8c30-2a9619af9905";
async function deletion(memorial: string, operation: "open" | "close" | "prepare" | "cancel", intent?: string): Promise<{ outcome: string; intent: string }> {
  const owner = await ownerOf(memorial);
  const auth = await q(`select auth_user_id from owners where id='${owner}';`);
  const call =
    operation === "close"
      ? `confirm_memorial_deletion_fixture('${memorial}','${owner}','${auth}','draft','${intent}')`
      : operation === "prepare"
        ? `prepare_memorial_deletion_v2('${memorial}','${owner}','${auth}','draft','${intent}',null,'${REGISTER_EPOCH}',repeat('a',64))`
        : `owner_memorial_deletion_v1('${memorial}','${owner}','${auth}','${operation}','draft'${intent ? `,'${intent}'` : ""})`;
  const out = await svc(`select (r->>'outcome')||'|'||coalesce(r->>'intent','-') from (select ${call} r) t;`);
  const [outcome, id] = out.split("|");
  return { outcome, intent: id };
}
/** Finalise une opération préparée par les seules fonctions réelles du registre. */
async function finalizeDeletion(operationId: string): Promise<string> {
  return q(`select case
      when (c->>'id')::uuid is distinct from '${operationId}'::uuid then 'claimed_other'
      when finish_memorial_deletion_receipt_v2('${REGISTER_EPOCH}',repeat('a',64),'${operationId}',
        encode(sha256(convert_to(seal_memorial_deletion_receipt_v1('${operationId}','e2e:${operationId}'),'UTF8')),'hex'))
        then 'finalized' else 'not_finished' end
    from (select claim_memorial_deletion_receipt_v2('${REGISTER_EPOCH}',repeat('a',64)) c) t;`);
}
async function closeMemorial(memorial: string): Promise<string> {
  const opened = await deletion(memorial, "open");
  return (await deletion(memorial, "close", opened.intent)).outcome;
}
async function reconcile(limits: Partial<ReconcileLimits> = {}) {
  tick();
  return runCommerceReconcile(
    { provider: fake, repository, environment: ENV, now: Date.now, log: (event) => logs.push(JSON.stringify(event)) },
    { ...DEFAULT_RECONCILE_LIMITS, ...limits },
  );
}
/** Rapprochement limité aux commandes et paiements de la recette en cours. */
async function park(): Promise<void> {
  await q(`set session_replication_role = replica;
    update commerce_orders set next_reconcile_at = now() + interval '100 years';
    update stripe_webhook_events set next_attempt_at = now() + interval '100 years', lease_until = now() + interval '100 years';
    update commerce_payments set next_check_at = now() + interval '100 years';`);
}
async function due(order: string): Promise<void> {
  await q(`set session_replication_role = replica; update commerce_orders set next_reconcile_at = now() - interval '1 second' where id='${order}';`);
}

// --- notifications signées ------------------------------------------------
let eventSequence = 0;
function signedEvent(type: string, object: { id: string; object: string }, options: { livemode?: boolean; secret?: string; timestamp?: number; id?: string; created?: number } = {}) {
  eventSequence += 1;
  const id = options.id ?? `evt_Sim${String(eventSequence).padStart(6, "0")}${randomBytes(4).toString("hex")}`;
  const payload = JSON.stringify({
    id,
    object: "event",
    api_version: "2026-11-18.endive",
    created: options.created ?? nowSec(),
    livemode: options.livemode ?? false,
    type,
    data: { object },
  });
  const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: options.secret ?? SECRET, timestamp: options.timestamp ?? nowSec() });
  return { id, payload, header };
}
async function deliver(event: { payload: string; header: string | null }): Promise<number> {
  tick();
  const response = await handleStripeWebhook({ environment: ENV, secrets: [SECRET, PREVIOUS_SECRET], repository, sync, nowMs: Date.now }, event.payload, event.header);
  return response.status;
}
const sessionEvent = (type: string, sessionId: string) => signedEvent(type, { id: sessionId, object: "checkout.session" });
async function eventState(id: string): Promise<string> {
  return (await q(`select state from stripe_webhook_events where event_id='${id}';`)) || "-";
}
const urlOf = (result: { status: string; checkoutUrl?: string }) => ("checkoutUrl" in result && result.checkoutUrl ? result.checkoutUrl : "-");

async function main(): Promise<void> {
  // Les journaux des modules ne doivent rien laisser fuir : ils sont capturés.
  console.log = (...args: unknown[]) => logs.push(args.map(String).join(" "));
  console.info = console.log;
  console.warn = console.log;
  console.error = console.log;
  await park();
  await bootstrapPriceRegistry();

  // ---------------------------------------------------------------- B2 / B4
  const m1 = nextMemorial();
  const r1 = await start(m1);
  const o1 = await orderOf(m1);
  const s1 = await sessionOf(o1);
  check("C1B E2E: a checkout is created with the stored parameters and its URL handed back", `redirect|https://checkout.stripe.com/c/pay/${s1}|open`, `${r1.status}|${urlOf(r1)}|${(await state(o1)).split("|")[0]}`);
  const creates = fake.calls.createCheckoutSession ?? 0;
  const r1b = await start(m1);
  check("C1B E2E: a second click reuses the same session, no second creation at Stripe", `redirect|${urlOf(r1)}|${creates}`, `${r1b.status}|${urlOf(r1b)}|${fake.calls.createCheckoutSession ?? 0}`);
  const stored = await q(`select create_params::text from commerce_orders where id='${o1}';`);
  const sent = fake.session(s1);
  check(
    "C1B E2E: the session at Stripe carries the order reference, absolute expiry and card-only, no currency conversion",
    `${o1}|${o1}|true|card|false`,
    `${sent.clientReferenceId}|${sent.metadata.heritage_order_id ?? "-"}|${JSON.parse(stored).expires_at === sent.expiresAt}|${JSON.parse(stored).allowed_payment_method_types.join(",")}|${JSON.parse(stored).adaptive_pricing.enabled}`,
  );
  const chargeAt = nowSec() - 30;
  fake.pay(s1, { chargeCreated: chargeAt });
  const e1 = sessionEvent("checkout.session.completed", s1);
  check("C1B E2E: a signed completed event is journaled, re-read at Stripe and grants Premium", "200|paid|granted|collected|complet|false|processed", `${await deliver(e1)}|${await state(o1)}|${await access(m1)}|${await eventState(e1.id)}`);
  check(
    "C1B E2E B5: amount collected kept, provider payment date = card charge creation",
    `11900|eur|${chargeAt}`,
    await q(`select amount_cents||'|'||currency||'|'||extract(epoch from provider_paid_at)::bigint from commerce_payments where order_id='${o1}' and role='primary';`),
  );
  const e1dup = { ...e1 };
  check(
    "C1B E2E: the same event delivered again is acknowledged without effect (one ledger entry, one upgrade)",
    "200|1|1",
    `${await deliver(e1dup)}|${await q(`select count(*) from commerce_ledger_entries where order_id='${o1}' and entry_type='payment';`)}|${await q(`select count(*) from memorial_access_events where memorial_id='${m1}' and event='access.upgraded';`)}`,
  );
  const e1other = sessionEvent("checkout.session.completed", s1);
  check("C1B E2E: a second distinct event for the same paid session changes nothing", "200|paid|granted|collected|1", `${await deliver(e1other)}|${await state(o1)}|${await q(`select count(*) from commerce_ledger_entries where order_id='${o1}' and entry_type='payment';`)}`);

  // ---------------------------------------------------------------- B3 : signatures
  const sig = sessionEvent("checkout.session.completed", s1);
  const before = await q("select count(*) from stripe_webhook_events;");
  const wrong = signedEvent("checkout.session.completed", { id: s1, object: "checkout.session" }, { secret: `whsec_${randomBytes(24).toString("hex")}` });
  const stale = signedEvent("checkout.session.completed", { id: s1, object: "checkout.session" }, { timestamp: nowSec() - 301 });
  const future = signedEvent("checkout.session.completed", { id: s1, object: "checkout.session" }, { timestamp: nowSec() + 301 });
  const altered = { payload: sig.payload.replace('"livemode":false', '"livemode":false ') , header: sig.header };
  const liveEvent = signedEvent("checkout.session.completed", { id: s1, object: "checkout.session" }, { livemode: true });
  const big = { payload: " ".repeat(512 * 1024 + 1), header: sig.header };
  check(
    "C1B E2E B3: wrong secret, stale, future, altered body, missing header, wrong environment, oversized: refused, nothing journaled",
    `401|401|401|401|401|400|413|${before}`,
    `${await deliver(wrong)}|${await deliver(stale)}|${await deliver(future)}|${await deliver(altered)}|${await deliver({ payload: sig.payload, header: null })}|${await deliver(liveEvent)}|${await deliver(big)}|${await q("select count(*) from stripe_webhook_events;")}`,
  );
  const rotated = signedEvent("checkout.session.expired", { id: s1, object: "checkout.session" }, { secret: PREVIOUS_SECRET });
  check("C1B E2E B3: during a secret rotation the previous secret is still accepted", "200|processed", `${await deliver(rotated)}|${await eventState(rotated.id)}`);
  const ignored = signedEvent("customer.created", { id: "cus_Sim1", object: "customer" });
  check("C1B E2E B3: an untracked event type is acknowledged and never processed", "200|0", `${await deliver(ignored)}|${await q(`select count(*) from stripe_webhook_events where event_id='${ignored.id}' and state='processed' and outcome='applied';`)}`);

  // ---------------------------------------------------------------- B2 : tarif
  const m2 = nextMemorial();
  const priceCalls = fake.calls.createCheckoutSession ?? 0;
  // 10-C.2 — un pointeur qui désigne un prix non conforme au registre (montant faux).
  const wrongPrice = createCheckoutService({ config: { ...config, pointerLookupKey: "sim_wrong_lookup" }, provider: fake, repository, sync });
  const r2a = await wrongPrice.startCheckout(await startInput(m2));
  fake.inject("retrievePrice", new PaymentProviderError("ambiguous", "api_error", 500));
  const r2b = await start(m2);
  const byLookup = createCheckoutService({ config: { ...config, pointerLookupKey: "sim_heritage_lookup" }, provider: fake, repository, sync });
  const unknownLookup = createCheckoutService({ config: { ...config, pointerLookupKey: "sim_missing_lookup" }, provider: fake, repository, sync });
  const r2c = await unknownLookup.startCheckout(await startInput(m2));
  check(
    "C1B E2E B2: incoherent price, unavailable price, unknown lookup key: refused before any order or session",
    `unavailable:price_mismatch|unavailable:price_unavailable|unavailable:price_unavailable|0|${priceCalls}`,
    `${r2a.status}:${"reason" in r2a ? r2a.reason : ""}|${r2b.status}:${"reason" in r2b ? r2b.reason : ""}|${r2c.status}:${"reason" in r2c ? r2c.reason : ""}|${await q(`select count(*) from commerce_orders where memorial_id='${m2}';`)}|${fake.calls.createCheckoutSession ?? 0}`,
  );
  const r2d = await byLookup.startCheckout(await startInput(m2));
  check("C1B E2E B2: the price referenced by lookup key is accepted when conform", "redirect", r2d.status);
  const stranger = await ownerOf(nextMemorial());
  const r2e = await checkout.startCheckout({ ...(await startInput(m2)), ownerId: stranger });
  check("C1B E2E B2: another owner cannot open a checkout for this memorial", "refused", r2e.status);

  // ---------------------------------------------------------------- créations concurrentes
  const m3 = nextMemorial();
  const createsBefore = fake.calls.createCheckoutSession ?? 0;
  const [c1, c2] = await Promise.all([start(m3), start(m3)]);
  const statuses = [c1.status, c2.status].sort().join(",");
  check(
    "C1B E2E: two concurrent clicks give one order and one Stripe session (the other click reuses or waits)",
    "1|1|true",
    `${await q(`select count(*) from commerce_orders where memorial_id='${m3}';`)}|${(fake.calls.createCheckoutSession ?? 0) - createsBefore}|${statuses === "redirect,redirect" || statuses === "in_progress,redirect"}`,
  );

  // ---------------------------------------------------------------- créations ambiguës
  const m4 = nextMemorial();
  fake.inject("createCheckoutSession", new PaymentProviderError("ambiguous", "connection", null), true);
  const r4 = await start(m4);
  const o4 = await orderOf(m4);
  check("C1B E2E: a lost response (session created, answer lost) leaves the order uncertain and blocking", "in_progress|unknown|refused", `${r4.status}|${(await state(o4)).split("|")[0]}|${(await start(m4)).status === "in_progress" ? "refused" : "offered"}`);
  const sessionsBefore = fake.sessionIds().length;
  await shift(o4, "3 minutes");
  await due(o4);
  await reconcile();
  check(
    "C1B E2E: the reconciliation replays the IDENTICAL request (same key, same parameters): same session, order open",
    `open|${sessionsBefore}|${o4}`,
    `${(await state(o4)).split("|")[0]}|${fake.sessionIds().length}|${fake.session(await sessionOf(o4)).clientReferenceId}`,
  );

  const m5 = nextMemorial();
  fake.inject("createCheckoutSession", new PaymentProviderError("definitive", "parameter_invalid", 400));
  const r5 = await start(m5);
  check("C1B E2E: a definitive refusal on the first call is a proven failure, a new attempt is possible", "unavailable|create_failed|redirect", `${r5.status}|${(await state(await orderOf(m5))).split("|")[0]}|${(await start(m5)).status}`);

  // Absence : rien n'a été créé chez Stripe.
  const m6 = nextMemorial();
  fake.inject("createCheckoutSession", new PaymentProviderError("ambiguous", "timeout", null));
  await start(m6);
  const o6 = await orderOf(m6);
  await shift(o6, "3 hours");
  await due(o6);
  const sum6 = await reconcile();
  check(
    "C1B E2E B6: no session at Stripe, replay window closed, complete inventory: absence proven, attempt released",
    "create_failed|true|absence_proven|1",
    `${(await state(o6)).split("|")[0]}|${await q(`select (absence_proof->>'complete') from commerce_orders where id='${o6}';`)}|${await q(`select create_failure_code from commerce_orders where id='${o6}';`)}|${sum6.absenceProven}`,
  );

  // Inventaire incomplet, interrompu, en erreur : jamais de libération.
  const m7 = nextMemorial();
  fake.inject("createCheckoutSession", new PaymentProviderError("ambiguous", "timeout", null));
  await start(m7);
  const o7 = await orderOf(m7);
  await shift(o7, "3 hours");
  // Bruit DANS la fenêtre d'inventaire de la commande reculée de 3 h.
  for (let i = 0; i < 120; i += 1) fake.seedSession({ clientReferenceId: randomUUID(), created: nowSec() - 3 * 3600 + 600 });
  await due(o7);
  await reconcile({ inventoryPages: 1 });
  const afterTruncated = (await state(o7)).split("|")[0];
  fake.inject("listCheckoutSessions", new PaymentProviderError("ambiguous", "connection", null));
  await due(o7);
  await reconcile();
  const afterNetwork = (await state(o7)).split("|")[0];
  fake.inject("listCheckoutSessions", new PaymentProviderError("temporary", "rate_limited", 429), false);
  await due(o7);
  await reconcile({ inventoryPages: 3 });
  const afterInterrupted = (await state(o7)).split("|")[0];
  await due(o7);
  await reconcile({ providerCalls: 1 });
  const afterBudget = (await state(o7)).split("|")[0];
  check(
    "C1B E2E B6: truncated inventory, network error, interrupted pagination, exhausted budget: the attempt stays blocked",
    "unknown|unknown|unknown|unknown|null",
    `${afterTruncated}|${afterNetwork}|${afterInterrupted}|${afterBudget}|${await q(`select coalesce(absence_proof::text,'null') from commerce_orders where id='${o7}';`)}`,
  );
  await shift(o7, "1 day");
  fake.inject("listCheckoutSessions", new PaymentProviderError("ambiguous", "connection", null));
  await due(o7);
  await reconcile();
  check("C1B E2E B6: still unproven a day after expiry: an incident is opened, the attempt is never released by time alone", "unknown|P2:open:investigate", `${(await state(o7)).split("|")[0]}|${await incident(o7, "creation_unresolved")}`);

  // Session retrouvée tardivement par l'inventaire ; inventaire contradictoire.
  const m8 = nextMemorial();
  fake.inject("createCheckoutSession", new PaymentProviderError("ambiguous", "timeout", null), true);
  await start(m8);
  const o8 = await orderOf(m8);
  const late = fake.sessionIds().find((id) => fake.session(id).clientReferenceId === o8)!;
  fake.pay(late);
  await shift(o8, "3 hours");
  await due(o8);
  await reconcile();
  check("C1B E2E B6: a session found late by the inventory and paid is applied: Premium granted, no absence proof", "paid|granted|collected|null", `${await state(o8)}|${await q(`select coalesce(absence_proof::text,'null') from commerce_orders where id='${o8}';`)}`);

  const m9 = nextMemorial();
  fake.inject("createCheckoutSession", new PaymentProviderError("ambiguous", "timeout", null));
  await start(m9);
  const o9 = await orderOf(m9);
  const ghostA = fake.seedSession({ clientReferenceId: o9, created: nowSec() - 30 });
  fake.seedSession({ clientReferenceId: o9, created: nowSec() - 20 });
  fake.pay(ghostA);
  await shift(o9, "3 hours");
  await due(o9);
  await reconcile();
  check(
    "C1B E2E B6: contradictory inventory (two sessions for one order): never an absence proof, the paid one is kept",
    "false|true",
    `${(await state(o9)).startsWith("create_failed")}|${(await q(`select count(*) from commerce_payments where payment_intent_id='${fake.session(ghostA).paymentIntentId}';`)) === "1"}`,
  );

  // ---------------------------------------------------------------- expiration concurrente du paiement
  const m10 = nextMemorial();
  await start(m10);
  const o10 = await orderOf(m10);
  const s10 = await sessionOf(o10);
  const closed10 = await closeMemorial(m10);
  fake.during("expireCheckoutSession", () => {
    fake.pay(s10);
  });
  await due(o10);
  await reconcile();
  check(
    "C1B E2E: expiry requested (memorial closed) while the client pays: the payment wins at Stripe, is recorded, refused_deleted, P1 refund, no resurrection",
    "closed|paid|refused_deleted|collected|1|P1:open:refund_full_payment|avis|true",
    `${closed10}|${await state(o10)}|${await q(`select count(*) from commerce_payments where order_id='${o10}';`)}|${await incident(o10, "deleted_memorial_payment")}|${await access(m10)}`,
  );

  // ---------------------------------------------------------------- paiement différé
  const m11 = nextMemorial();
  await start(m11);
  const o11 = await orderOf(m11);
  const s11 = await sessionOf(o11);
  fake.pay(s11, { deferred: true });
  const e11 = sessionEvent("checkout.session.completed", s11);
  const st11a = `${await deliver(e11)}|${await state(o11)}`;
  fake.settleDeferred(s11, true);
  const e11b = sessionEvent("checkout.session.async_payment_succeeded", s11);
  check("C1B E2E: deferred payment: completed-but-unpaid is processing without rights; success then grants", "200|processing|pending|none|200|paid|granted|collected", `${st11a}|${await deliver(e11b)}|${await state(o11)}`);
  const m12 = nextMemorial();
  await start(m12);
  const o12 = await orderOf(m12);
  const s12 = await sessionOf(o12);
  fake.pay(s12, { deferred: true });
  await deliver(sessionEvent("checkout.session.completed", s12));
  fake.settleDeferred(s12, false);
  const e12 = sessionEvent("checkout.session.async_payment_failed", s12);
  check("C1B E2E: deferred payment that fails: no rights, nothing collected", "200|failed|not_applicable|none|avis|false", `${await deliver(e12)}|${await state(o12)}|${await access(m12)}`);

  // Désordre : « expired » reçu après le paiement.
  const m13 = nextMemorial();
  await start(m13);
  const o13 = await orderOf(m13);
  const s13 = await sessionOf(o13);
  fake.pay(s13);
  const e13late = sessionEvent("checkout.session.expired", s13);
  const e13 = sessionEvent("checkout.session.completed", s13);
  check("C1B E2E: events out of order (expired delivered first) never undo a payment: Stripe is re-read", "200|200|paid|granted|collected", `${await deliver(e13late)}|${await deliver(e13)}|${await state(o13)}`);

  // ---------------------------------------------------------------- interrompu puis repris
  const m14 = nextMemorial();
  await start(m14);
  const o14 = await orderOf(m14);
  const s14 = await sessionOf(o14);
  fake.pay(s14);
  fake.inject("retrieveCheckoutSession", new PaymentProviderError("ambiguous", "connection", null));
  const e14 = sessionEvent("checkout.session.completed", s14);
  const first14 = `${await deliver(e14)}|${await eventState(e14.id)}|${(await state(o14)).split("|")[0]}`;
  await q(`set session_replication_role = replica; update stripe_webhook_events set next_attempt_at = now() - interval '1 second' where event_id='${e14.id}';`);
  await reconcile();
  check("C1B E2E: a failed processing is never marked done (500, retry); the resumed event then grants", "500|retry|open|processed|paid|granted|collected", `${first14}|${await eventState(e14.id)}|${await state(o14)}`);

  // ---------------------------------------------------------------- paiement sans commande, excédentaire
  const orphanSession = fake.seedSession({ clientReferenceId: null, created: nowSec() - 10 });
  const orphanPi = fake.pay(orphanSession);
  check(
    "C1B E2E: a payment with no order is recorded as an orphan, then re-examined by the bounded orphan claim",
    "200|orphan|11900|1",
    `${await deliver(sessionEvent("checkout.session.completed", orphanSession))}|${await q(`select role||'|'||amount_cents from commerce_payments where payment_intent_id='${orphanPi}';`)}|${(await reconcile()).orphans}`,
  );
  const excessSession = fake.seedSession({ clientReferenceId: o13, metadata: fake.session(s13).metadata, created: nowSec() - 5, lineItems: fake.session(s13).lineItems });
  const excessPi = fake.pay(excessSession);
  await deliver(sessionEvent("checkout.session.completed", excessSession));
  const excessCharge = fake.session(excessSession).paymentIntent!.latestCharge!.id;
  check("C1B E2E: a second paid session for the same order is an excess payment, the first keeps the rights", "excess|paid|granted|collected", `${await q(`select role from commerce_payments where payment_intent_id='${excessPi}';`)}|${await state(o13)}`);
  const excessRefund = fake.addRefund({ amount: 11_900, currency: "eur", status: "succeeded", paymentIntentId: excessPi, chargeId: excessCharge });
  check(
    "C1B E2E: refunding only the excess payment touches neither the primary payment nor the rights",
    "200|refunded|collected|paid|granted|collected|complet|false",
    `${await deliver(signedEvent("refund.created", { id: excessRefund, object: "refund" }))}|${await q(`select financial_state from commerce_payments where payment_intent_id='${excessPi}';`)}|${await q(`select financial_state from commerce_payments where order_id='${o13}' and role='primary';`)}|${await state(o13)}|${await access(m13)}`,
  );

  // ---------------------------------------------------------------- remboursements
  const pi1 = fake.session(s1).paymentIntentId!;
  const ch1 = fake.session(s1).paymentIntent!.latestCharge!.id;
  const partial = fake.addRefund({ amount: 4_000, currency: "eur", status: "pending", paymentIntentId: pi1, chargeId: ch1 });
  const st1a = `${await deliver(signedEvent("refund.created", { id: partial, object: "refund" }))}|${(await state(o1)).split("|")[2]}`;
  fake.setRefundStatus(partial, "succeeded");
  const st1b = `${await deliver(signedEvent("refund.updated", { id: partial, object: "refund" }))}|${(await state(o1)).split("|")[2]}`;
  const failed = fake.addRefund({ amount: 1_000, currency: "eur", status: "failed", paymentIntentId: pi1, chargeId: ch1 });
  const st1c = `${await deliver(signedEvent("refund.failed", { id: failed, object: "refund" }))}|${(await state(o1)).split("|")[2]}`;
  fake.addRefund({ amount: 7_900, currency: "eur", status: "succeeded", paymentIntentId: pi1, chargeId: ch1 });
  const st1d = `${await deliver(signedEvent("charge.refunded", { id: ch1, object: "charge" }))}|${(await state(o1)).split("|")[2]}`;
  check(
    "C1B E2E: partial pending, partial succeeded, failed, then full refund through charge.refunded",
    "200|collected|200|partially_refunded|200|partially_refunded|200|refunded",
    `${st1a}|${st1b}|${st1c}|${st1d}`,
  );
  check("C1B E2E: an ordinary refund has no effect on rights (no automatic revocation)", "granted|complet|false|11900", `${(await state(o1)).split("|")[1]}|${await access(m1)}|${await q(`select amount_refunded from commerce_payments where order_id='${o1}' and role='primary';`)}`);

  // Remboursement reçu avant son paiement : différé, puis rattaché.
  const m15 = nextMemorial();
  await start(m15);
  const o15 = await orderOf(m15);
  const s15 = await sessionOf(o15);
  const pi15 = fake.pay(s15);
  const ch15 = fake.session(s15).paymentIntent!.latestCharge!.id;
  const early = fake.addRefund({ amount: 11_900, currency: "eur", status: "succeeded", paymentIntentId: pi15, chargeId: ch15 });
  const eEarly = signedEvent("refund.created", { id: early, object: "refund" });
  const st15a = `${await deliver(eEarly)}|${await eventState(eEarly.id)}`;
  await deliver(sessionEvent("checkout.session.completed", s15));
  await q(`set session_replication_role = replica; update stripe_webhook_events set next_attempt_at = now() - interval '1 second' where event_id='${eEarly.id}';`);
  await reconcile();
  check("C1B E2E: a refund received before its payment is deferred (500), then attached to the right payment", "500|deferred|processed|refunded|1", `${st15a}|${await eventState(eEarly.id)}|${(await state(o15)).split("|")[2]}|${await q(`select count(*) from commerce_financial_objects where stripe_object_id='${early}' and order_id='${o15}';`)}`);

  // ---------------------------------------------------------------- contestations dans le désordre
  const m16 = nextMemorial();
  await start(m16);
  const o16 = await orderOf(m16);
  const s16 = await sessionOf(o16);
  const pi16 = fake.pay(s16);
  await deliver(sessionEvent("checkout.session.completed", s16));
  const dispute = fake.addDispute({ amount: 11_900, currency: "eur", status: "lost", paymentIntentId: pi16, chargeId: fake.session(s16).paymentIntent!.latestCharge!.id, fundsMovements: [-11_900] });
  const closedFirst = signedEvent("charge.dispute.closed", { id: dispute, object: "dispute" });
  const createdLast = signedEvent("charge.dispute.created", { id: dispute, object: "dispute" });
  check(
    "C1B E2E: dispute events out of order (closed before created): final state from Stripe, funds withdrawn once, incident opened",
    `200|200|lost|1|dispute_lost|true`,
    `${await deliver(closedFirst)}|${await deliver(createdLast)}|${await q(`select status from commerce_financial_objects where stripe_object_id='${dispute}';`)}|${await q(`select count(*) from commerce_financial_objects where stripe_object_id='${dispute}';`)}|${(await state(o16)).split("|")[2]}|${(await q(`select count(*) from commerce_incidents where order_id='${o16}';`)) !== "0"}`,
  );
  fake.setDispute(dispute, { status: "appeal_under_review" });
  check("C1B E2E: dispute appeal statuses (API 2026-11-18) are accepted", "200|appeal_under_review", `${await deliver(signedEvent("charge.dispute.updated", { id: dispute, object: "dispute" }))}|${await q(`select status from commerce_financial_objects where stripe_object_id='${dispute}';`)}`);

  // ---------------------------------------------------------------- promotion et date de paiement
  const promo = { promotionCodeId: "promo_SimTen", promotionCodeText: "SIMTEN", couponId: "sim10", amountDiscount: 1_190 };
  const validUntil = new Date(Date.now() + 4_000).toISOString();
  await svc(`select authorize_commerce_promotion_v1('test','{"promotion_code_id":"promo_SimTen","coupon_id":"sim10","code_text":"SIMTEN","max_discount_basis_points":1000,"valid_from":"2020-01-01T00:00:00Z","valid_until":"${validUntil}"}'::jsonb,'${ACTOR}');`);
  const m17 = nextMemorial();
  await start(m17);
  const o17 = await orderOf(m17);
  const s17 = await sessionOf(o17);
  fake.pay(s17, { promotion: promo, chargeCreated: nowSec() });
  const m18 = nextMemorial();
  await start(m18);
  const o18 = await orderOf(m18);
  const s18 = await sessionOf(o18);
  fake.pay(s18, { promotion: promo, paymentMethodType: "sepa_debit" });
  await new Promise((resolve) => setTimeout(resolve, 5_000));
  await deliver(sessionEvent("checkout.session.completed", s17));
  await deliver(sessionEvent("checkout.session.completed", s18));
  check(
    "C1B E2E B5: promotion expired after a dated card payment: still authorized (evaluated at the payment date), 10710 collected",
    "paid|granted|collected|true|10710|true",
    `${await state(o17)}|${await q(`select discount_authorized||'|'||amount_total from commerce_orders where id='${o17}';`)}|${(await q(`select (provider_paid_at is not null) from commerce_payments where order_id='${o17}';`)) === "t"}`,
  );
  check(
    "C1B E2E B5: no reliable payment date (not a card): the date stays absent, the expired promotion is not authorized, rights held",
    "t|f|held",
    `${await q(`select (provider_paid_at is null) from commerce_payments where order_id='${o18}';`)}|${await q(`select discount_authorized from commerce_orders where id='${o18}';`)}|${(await state(o18)).split("|")[1]}`,
  );

  // ---------------------------------------------------------------- CI-11-01
  // (1) création admise avant la fermeture, encore en vol quand l'hommage se ferme.
  const mc1 = nextMemorial();
  fake.during("createCheckoutSession", async () => {
    await deletion(mc1, "open");
  });
  const rc1 = await start(mc1);
  const oc1 = await orderOf(mc1);
  const sc1 = await sessionOf(oc1);
  check(
    "CI-11-01 (1): creation in flight when the deletion intent opens: the URL is never handed out, the session is expired at Stripe",
    "refused:deletion_pending|expired|expired|not_applicable",
    `${rc1.status}:${"reason" in rc1 ? rc1.reason : ""}|${fake.session(sc1).status}|${(await state(oc1)).split("|")[0]}|${(await state(oc1)).split("|")[1]}`,
  );

  // (2) session retrouvée après la fermeture définitive.
  const mc2 = nextMemorial();
  fake.inject("createCheckoutSession", new PaymentProviderError("ambiguous", "timeout", null), true);
  await start(mc2);
  const oc2 = await orderOf(mc2);
  const closed2 = await closeMemorial(mc2);
  await shift(oc2, "3 hours");
  await due(oc2);
  await reconcile();
  await due(oc2);
  await reconcile();
  const sc2 = await sessionOf(oc2);
  check(
    "CI-11-01 (2): session found after closure: recorded, expired at Stripe by the reconciliation, never offered, no rights",
    `closed|expired|expired|not_applicable|avis|true`,
    `${closed2}|${sc2 === "-" ? "-" : fake.session(sc2).status}|${(await state(oc2)).split("|")[0]}|${(await state(oc2)).split("|")[1]}|${await access(mc2)}`,
  );

  // (3) paiement pendant l'état préparé (intention ouverte).
  const mc3 = nextMemorial();
  await start(mc3);
  const oc3 = await orderOf(mc3);
  const sc3 = await sessionOf(oc3);
  const intent3 = await deletion(mc3, "open");
  fake.pay(sc3);
  await deliver(sessionEvent("checkout.session.completed", sc3));
  check(
    "CI-11-01 (3): payment while the deletion intent is open (pre-B.5 contract C3): granted, the stale intent is refused and must be renewed",
    "paid|granted|collected|complet|false|refused",
    `${await state(oc3)}|${await access(mc3)}|${(await deletion(mc3, "close", intent3.intent)).outcome}`,
  );

  // (4) paiement capturé avant la finalisation, notification traitée après.
  const mc4 = nextMemorial();
  await start(mc4);
  const oc4 = await orderOf(mc4);
  const sc4 = await sessionOf(oc4);
  fake.pay(sc4);
  const closed4 = await closeMemorial(mc4);
  check(
    "CI-11-01 (4): payment captured before the registry is finalized, notified after: refused_deleted, P1 full refund recommended",
    "closed|200|paid|refused_deleted|collected|P1:open:refund_full_payment",
    `${closed4}|${await deliver(sessionEvent("checkout.session.completed", sc4))}|${await state(oc4)}|${await incident(oc4, "deleted_memorial_payment")}`,
  );

  // (5) rejeu refusé après la fermeture.
  const mc5 = nextMemorial();
  fake.inject("createCheckoutSession", new PaymentProviderError("ambiguous", "timeout", null));
  await start(mc5);
  const oc5 = await orderOf(mc5);
  await closeMemorial(mc5);
  const createsC5 = fake.calls.createCheckoutSession ?? 0;
  await shift(oc5, "3 minutes");
  await due(oc5);
  await reconcile();
  check(
    "CI-11-01 (5): after closure an uncertain creation is never replayed (no new payable session)",
    `${createsC5}|replay_refused|unknown`,
    `${fake.calls.createCheckoutSession ?? 0}|${await svc(`select begin_checkout_replay_v1('test','${oc5}')->>'outcome';`)}|${(await state(oc5)).split("|")[0]}`,
  );

  // (6) traces financières conservées.
  check(
    "CI-11-01 (6): financial traces of the deleted memorial are kept (order, payment, ledger) and cannot be removed",
    "1|1|1|1",
    `${await q(`select count(*) from commerce_orders where id='${oc4}';`)}|${await q(`select count(*) from commerce_payments where order_id='${oc4}';`)}|${await q(`select count(*) from commerce_ledger_entries where order_id='${oc4}' and entry_type='payment';`)}|${(await q(`select 1 from commerce_orders where id='${oc4}';`)) === "1" && (await deleteRefused(oc4)) ? 1 : 0}`,
  );

  // (7) aucune résurrection, même après rejeu des notifications et du rapprochement.
  await deliver(sessionEvent("checkout.session.completed", sc4));
  await due(oc4);
  await reconcile();
  check(
    "CI-11-01 (7): no resurrection: replayed notification and reconciliation leave the deleted memorial deleted, no upgrade",
    "avis|true|avis|true|0|0",
    `${await access(mc4)}|${await access(mc2)}|${await q(`select count(*) from memorial_access_events where memorial_id in ('${mc4}','${mc2}') and event='access.upgraded';`)}|${await q(`select count(*) from commerce_orders where memorial_id in ('${mc4}','${mc2}') and grant_state='granted';`)}`,
  );

  // ================================================================ 10-C.1-B-R1
  // R1 — dernier contrôle avant remise, chemin « reuse » : l'état change entre
  // la décision SQL (réutiliser) et la remise de l'URL.
  async function reuseRace(memorial: string, between: () => Promise<void>) {
    let armed = true;
    const racing = {
      ...repository,
      beginCheckout: async (input: Parameters<typeof repository.beginCheckout>[0]) => {
        const begun = await repository.beginCheckout(input);
        if (armed && begun.outcome === "reuse") {
          armed = false;
          await between();
        }
        return begun;
      },
    };
    tick();
    return createCheckoutService({ config, provider: fake, repository: racing, sync }).startCheckout(await startInput(memorial));
  }
  const mr1a = nextMemorial();
  await start(mr1a);
  const or1a = await orderOf(mr1a);
  const sr1a = await sessionOf(or1a);
  const reuseA = await reuseRace(mr1a, async () => {
    await closeMemorial(mr1a);
  });
  check(
    "C1B-R1 R1: reuse decided, then the memorial is closed before hand-off: no URL, session expired at Stripe, order expired, no rights",
    "refused:memorial_closed|expired|expired|not_applicable|avis|true",
    `${reuseA.status}:${"reason" in reuseA ? reuseA.reason : ""}|${fake.session(sr1a).status}|${(await state(or1a)).split("|").slice(0, 2).join("|")}|${await access(mr1a)}`,
  );
  const mr1b = nextMemorial();
  await start(mr1b);
  const or1b = await orderOf(mr1b);
  const sr1b = await sessionOf(or1b);
  const reuseB = await reuseRace(mr1b, async () => {
    await svc(`select outcome from upgrade_memorial_access_v1('${mr1b}','${await ownerOf(mr1b)}','admin','e2e-reuseB');`);
  });
  check(
    "C1B-R1 R1: reuse decided, then the memorial is converted by another channel: no URL, session expired, no second payment possible",
    "refused:already_complete|expired|complet",
    `${reuseB.status}:${"reason" in reuseB ? reuseB.reason : ""}|${fake.session(sr1b).status}|${(await access(mr1b)).split("|")[0]}`,
  );
  const mr1c = nextMemorial();
  await start(mr1c);
  const or1c = await orderOf(mr1c);
  const sr1c = await sessionOf(or1c);
  const reuseC = await reuseRace(mr1c, async () => {
    fake.pay(sr1c);
    await closeMemorial(mr1c);
  });
  check(
    "C1B-R1 R1: the payment won the race before the hand-off check: no URL, expiry refused by Stripe, payment applied per contract (refused_deleted, P1)",
    "refused:memorial_closed|complete|paid|refused_deleted|collected|P1:open:refund_full_payment|avis|true",
    `${reuseC.status}:${"reason" in reuseC ? reuseC.reason : ""}|${fake.session(sr1c).status}|${await state(or1c)}|${await incident(or1c, "deleted_memorial_payment")}|${await access(mr1c)}`,
  );
  const mr1d = nextMemorial();
  await start(mr1d);
  const or1d = await orderOf(mr1d);
  const sr1d = await sessionOf(or1d);
  fake.inject("expireCheckoutSession", new PaymentProviderError("ambiguous", "network", null));
  const reuseD = await reuseRace(mr1d, async () => {
    await closeMemorial(mr1d);
  });
  await due(or1d);
  await reconcile();
  check(
    "C1B-R1 R1: the expiry fails (network): no URL, nothing erased; the reconciliation expires the session afterwards",
    "refused:memorial_closed|1|expired|expired",
    `${reuseD.status}:${"reason" in reuseD ? reuseD.reason : ""}|${await q(`select count(*) from commerce_orders where id='${or1d}';`)}|${fake.session(sr1d).status}|${(await state(or1d)).split("|")[0]}`,
  );

  // R2 — exécution coupée par son échéance, puis reprise.
  const mr2 = nextMemorial();
  fake.inject("createCheckoutSession", new PaymentProviderError("ambiguous", "timeout", null));
  await start(mr2);
  const or2 = await orderOf(mr2);
  await shift(or2, "3 hours");
  await due(or2);
  fake.during("listCheckoutSessions", () => new Promise(() => {}));
  const startedR2 = Date.now();
  const cut = await reconcile({ deadlineMs: 1_500, writeReserveMs: 300, maxCallMs: 400, minCallMs: 100 });
  const elapsedR2 = Date.now() - startedR2;
  const afterCut = (await state(or2)).split("|")[0];
  await due(or2);
  await reconcile();
  check(
    "C1B-R1 R2: a hanging Stripe call is cut by the run's deadline: the run returns in time, nothing is concluded; the next run resumes and concludes",
    "true|unknown|create_failed",
    `${elapsedR2 < 2_500 && cut.absenceProven === 0}|${afterCut}|${(await state(or2)).split("|")[0]}`,
  );

  // R4 — deux lectures concurrentes d'un remboursement, réponses dans l'ordre inverse.
  const mr4 = nextMemorial();
  await start(mr4);
  const or4 = await orderOf(mr4);
  const sr4 = await sessionOf(or4);
  const pir4 = fake.pay(sr4);
  await deliver(sessionEvent("checkout.session.completed", sr4));
  const chr4 = fake.session(sr4).paymentIntent!.latestCharge!.id;
  const rer4 = fake.addRefund({ amount: 3_000, currency: "eur", status: "pending", paymentIntentId: pir4, chargeId: chr4 });
  let releaseOld!: () => void;
  fake.during("retrieveRefund", () => new Promise<void>((resolve) => (releaseOld = resolve)));
  const oldRead = sync.syncRefund(rer4);
  await new Promise((resolve) => setTimeout(resolve, 20));
  fake.setRefundStatus(rer4, "succeeded");
  const newRead = await sync.syncRefund(rer4);
  releaseOld();
  const oldOutcome = await oldRead;
  check(
    "C1B-R1 R4: two concurrent reads answered in reverse order: the late OLD answer never overwrites the newer state",
    "applied|applied|succeeded|partially_refunded|3000|0|2",
    `${newRead.result}|${oldOutcome.result}|${await q(`select status from commerce_financial_objects where stripe_object_id='${rer4}';`)}|${await q(`select financial_state||'|'||amount_refunded||'|'||amount_refund_pending from commerce_payments where payment_intent_id='${pir4}';`)}|${await q(`select count(*) from commerce_ledger_entries where stripe_object_id='${rer4}';`)}`,
  );
  fake.setRefundStatus(rer4, "pending");
  const staleEvent = signedEvent("refund.updated", { id: rer4, object: "refund" });
  const staleEventStatus = await deliver(staleEvent);
  fake.setRefundStatus(rer4, "succeeded");
  await q(`set session_replication_role = replica; update stripe_webhook_events set next_attempt_at = now() - interval '1 second' where event_id='${staleEvent.id}';`);
  await reconcile();
  check(
    "C1B-R1 R4: a NEWER read returning a stale regressed state is not applied (500, retry); the next read concludes; the admin-facing state never regressed",
    "500|processed|succeeded|partially_refunded",
    `${staleEventStatus}|${await eventState(staleEvent.id)}|${await q(`select status from commerce_financial_objects where stripe_object_id='${rer4}';`)}|${await q(`select financial_state from commerce_payments where payment_intent_id='${pir4}';`)}`,
  );

  // ================================================================ 10-C.1-I
  // CI-11-01 sur le candidat combiné : contrat Chef 11 intégré (11-E.3-B.5/B.6).
  // ÉTAT A = intention de suppression ouverte, non finalisée (contrat historique C3).
  // ÉTAT B = préparation durable (prepare_memorial_deletion_v2) : l'hommage est
  // déjà masqué, sa pierre tombale posée, `permanently_deleted_at` écrit ; la
  // finalisation (reçu du registre indépendant vérifié) n'arme que la purge.
  // Toutes les étapes passent par les fonctions réelles du registre.
  async function prepare(memorial: string): Promise<{ outcome: string; intent: string }> {
    const opened = await deletion(memorial, "open");
    const prepared = await deletion(memorial, "prepare", opened.intent);
    return { outcome: prepared.outcome, intent: opened.intent };
  }
  async function purge(memorial: string): Promise<string> {
    // Banc (fixture, superutilisateur, distinct de l'opération testée) : on
    // avance le temps de la file (échéance de contrôle du stockage).
    // Opération métier testée, entièrement sous service_role, comme le worker
    // réel : réclamation par claim_memorial_deletion_purge_pass_v1, clôture par
    // finish_memorial_deletion_purge_v1. 10-C.1-I-R1 : le contournement
    // superutilisateur (constat F-I-01) est retiré ; le droit EXECUTE de
    // service_role est rétabli par la migration Chef 11 20261210100000
    // (correctif 11-E.3-D). Le rôle effectif est retourné comme preuve.
    await q(`set session_replication_role = replica; update memorial_deletion_queue
      set next_attempt_at = now() - interval '10 years', storage_check_after = now() - interval '1 hour'
      where memorial_id='${memorial}' and completed_at is null;`);
    const claimed = await svc(`select claim_memorial_deletion_purge_pass_v1(array[]::uuid[])::text;`);
    const claim = JSON.parse(claimed) as { memorial_id: string; claim: string; revision: number };
    if (claim.memorial_id !== memorial) return `claimed_other`;
    const finished = await svc(`select current_user||'|'||finish_memorial_deletion_purge_v1('${memorial}','${claim.claim}',${claim.revision},'finished')::text;`);
    return finished === "service_role|true"
      ? `finished:service_role|${await q(`select count(*) from memorial_drafts where memorial_id='${memorial}';`)}`
      : `not_finished:${finished}`;
  }
  const upgrades = (memorial: string) => q(`select count(*) from memorial_access_events where memorial_id='${memorial}' and event='access.upgraded';`);
  const financialObjects = (order: string) => q(`select count(*) from commerce_financial_objects f join commerce_payments p on p.id=f.payment_id where p.order_id='${order}';`);

  // C.1 — paiement gagnant AVANT la préparation durable (état A).
  const mi1 = nextMemorial();
  await start(mi1);
  const oi1 = await orderOf(mi1);
  const si1 = await sessionOf(oi1);
  const staleIntent = await deletion(mi1, "open");
  fake.pay(si1);
  await deliver(sessionEvent("checkout.session.completed", si1));
  const grantedI1 = (await state(oi1)).split("|")[1];
  const staleI1 = (await deletion(mi1, "prepare", staleIntent.intent)).outcome;
  const accessBeforeI1 = await access(mi1);
  const preparedI1 = await prepare(mi1);
  check(
    "CI-11-01 C.1 (state A): payment wins before the durable preparation: rights granted, the stale intent is refused, the renewed one prepares the closure",
    "granted|refused|complet|false|pending|complet|true|-|finalized",
    `${grantedI1}|${staleI1}|${accessBeforeI1}|${preparedI1.outcome}|${await access(mi1)}|${await incident(oi1, "deleted_memorial_payment")}|${await finalizeDeletion(preparedI1.intent)}`,
  );

  // C.2 — préparation durable gagnante AVANT le paiement (état B).
  const mi2 = nextMemorial();
  await start(mi2);
  const oi2 = await orderOf(mi2);
  const si2 = await sessionOf(oi2);
  const preparedI2 = await prepare(mi2);
  fake.pay(si2);
  const deliveredI2 = await deliver(sessionEvent("checkout.session.completed", si2));
  const afterPayI2 = `${await state(oi2)}|${await incident(oi2, "deleted_memorial_payment")}|${await access(mi2)}|${await upgrades(mi2)}|${await financialObjects(oi2)}`;
  check(
    "CI-11-01 C.2 (state B): durable preparation first, then the payment: no Premium right, payment kept, P1 refund signalled to the PO, nothing refunded automatically; finalization unchanged",
    "pending|200|paid|refused_deleted|collected|P1:open:refund_full_payment|avis|true|0|0|finalized|paid|refused_deleted|collected",
    `${preparedI2.outcome}|${deliveredI2}|${afterPayI2}|${await finalizeDeletion(preparedI2.intent)}|${await state(oi2)}`,
  );

  // C.3 — paiement reçu pendant l'état préparé, avant finalisation (notification perdue : le rapprochement le trouve).
  const mi3 = nextMemorial();
  await start(mi3);
  const oi3 = await orderOf(mi3);
  const si3 = await sessionOf(oi3);
  fake.pay(si3);
  const preparedI3 = await prepare(mi3);
  await due(oi3);
  await reconcile();
  check(
    "CI-11-01 C.3 (state B): payment collected while prepared, found by the reconciliation before finalization: refused_deleted, P1, no right, no resurrection",
    "pending|paid|refused_deleted|collected|P1:open:refund_full_payment|avis|true|0|finalized",
    `${preparedI3.outcome}|${await state(oi3)}|${await incident(oi3, "deleted_memorial_payment")}|${await access(mi3)}|${await upgrades(mi3)}|${await finalizeDeletion(preparedI3.intent)}`,
  );

  // C.4 — création Stripe déjà autorisée, encore en vol, quand la préparation durable est validée.
  const mi4 = nextMemorial();
  let preparedI4 = { outcome: "-", intent: "-" };
  fake.during("createCheckoutSession", async () => {
    preparedI4 = await prepare(mi4);
  });
  const ri4 = await start(mi4);
  const oi4 = await orderOf(mi4);
  const si4 = await sessionOf(oi4);
  check(
    "CI-11-01 C.4 (state B): creation in flight when the closure is durably prepared: no URL, session expired at Stripe, order expired, no right",
    "refused:memorial_closed|pending|expired|expired|not_applicable|avis|true|finalized",
    `${ri4.status}:${"reason" in ri4 ? ri4.reason : ""}|${preparedI4.outcome}|${fake.session(si4).status}|${(await state(oi4)).split("|").slice(0, 2).join("|")}|${await access(mi4)}|${await finalizeDeletion(preparedI4.intent)}`,
  );

  // C.5 — session découverte après la fermeture (état B, avant finalisation).
  const mi5 = nextMemorial();
  fake.inject("createCheckoutSession", new PaymentProviderError("ambiguous", "timeout", null), true);
  await start(mi5);
  const oi5 = await orderOf(mi5);
  const preparedI5 = await prepare(mi5);
  await shift(oi5, "3 hours");
  await due(oi5);
  await reconcile();
  await due(oi5);
  await reconcile();
  const si5 = await sessionOf(oi5);
  check(
    "CI-11-01 C.5 (state B): session discovered after the closure: recorded, expired at Stripe, never offered, no right",
    "pending|expired|expired|not_applicable|avis|true|finalized",
    `${preparedI5.outcome}|${si5 === "-" ? "-" : fake.session(si5).status}|${(await state(oi5)).split("|").slice(0, 2).join("|")}|${await access(mi5)}|${await finalizeDeletion(preparedI5.intent)}`,
  );

  // C.6 — rejeu refusé après la fermeture (état B).
  const mi6 = nextMemorial();
  fake.inject("createCheckoutSession", new PaymentProviderError("ambiguous", "timeout", null));
  await start(mi6);
  const oi6 = await orderOf(mi6);
  const preparedI6 = await prepare(mi6);
  const createsI6 = fake.calls.createCheckoutSession ?? 0;
  await shift(oi6, "3 minutes");
  await due(oi6);
  await reconcile();
  check(
    "CI-11-01 C.6 (state B): no Checkout replay once the closure is prepared (no new payable session)",
    `pending|${createsI6}|replay_refused|finalized`,
    `${preparedI6.outcome}|${fake.calls.createCheckoutSession ?? 0}|${await svc(`select begin_checkout_replay_v1('test','${oi6}')->>'outcome';`)}|${await finalizeDeletion(preparedI6.intent)}`,
  );

  // C.7 — réutilisation Checkout refusée après la fermeture (état B).
  const mi7 = nextMemorial();
  await start(mi7);
  const oi7 = await orderOf(mi7);
  const si7 = await sessionOf(oi7);
  let preparedI7 = { outcome: "-", intent: "-" };
  const reuseI7 = await reuseRace(mi7, async () => {
    preparedI7 = await prepare(mi7);
  });
  check(
    "CI-11-01 C.7 (state B): reuse decided, closure prepared before hand-off: no URL, session expired, no right",
    "refused:memorial_closed|pending|expired|expired|not_applicable|avis|true|finalized",
    `${reuseI7.status}:${"reason" in reuseI7 ? reuseI7.reason : ""}|${preparedI7.outcome}|${fake.session(si7).status}|${(await state(oi7)).split("|").slice(0, 2).join("|")}|${await access(mi7)}|${await finalizeDeletion(preparedI7.intent)}`,
  );

  // C.8 — paiement excédentaire après la fermeture (premier paiement accordé en état A, hommage fermé ensuite).
  const mi8 = nextMemorial();
  await start(mi8);
  const oi8 = await orderOf(mi8);
  const si8 = await sessionOf(oi8);
  fake.pay(si8);
  await deliver(sessionEvent("checkout.session.completed", si8));
  const closedI8 = await closeMemorial(mi8);
  const excessI8 = fake.seedSession({ clientReferenceId: oi8, metadata: fake.session(si8).metadata, created: nowSec() - 5, lineItems: fake.session(si8).lineItems });
  const excessPiI8 = fake.pay(excessI8);
  const deliveredI8 = await deliver(sessionEvent("checkout.session.completed", excessI8));
  check(
    "CI-11-01 C.8: excess payment after closure: recorded as excess, traceable, refund signalled (never automatic), rights and closure unchanged",
    "closed|200|excess|collected|granted|complet|true|1|0",
    `${closedI8}|${deliveredI8}|${await q(`select role||'|'||financial_state from commerce_payments where payment_intent_id='${excessPiI8}';`)}|${(await state(oi8)).split("|")[1]}|${await access(mi8)}|${await upgrades(mi8)}|${await q(`select count(*) from commerce_financial_objects f join commerce_payments p on p.id=f.payment_id where p.payment_intent_id='${excessPiI8}';`)}`,
  );
  check(
    "CI-11-01 C.8: the excess payment opens a refund incident for the PO",
    "1",
    await q(`select count(*) from commerce_incidents where order_id='${oi8}' and state='open' and recommended_action like 'refund%';`),
  );

  // C.9 — remboursement ou contestation APRÈS la purge familiale.
  const purgedI2 = await purge(mi2);
  const purgedI3 = await purge(mi3);
  const piI2 = await q(`select payment_intent_id from commerce_payments where order_id='${oi2}' and role='primary';`);
  const refundI2 = fake.addRefund({ amount: 11_900, currency: "eur", status: "succeeded", paymentIntentId: piI2, chargeId: fake.session(si2).paymentIntent!.latestCharge!.id });
  const refundedI2 = await deliver(signedEvent("refund.created", { id: refundI2, object: "refund" }));
  const piI3 = await q(`select payment_intent_id from commerce_payments where order_id='${oi3}' and role='primary';`);
  const disputeI3 = fake.addDispute({ amount: 11_900, currency: "eur", status: "needs_response", paymentIntentId: piI3, chargeId: fake.session(si3).paymentIntent!.latestCharge!.id, fundsMovements: [-11_900] });
  const disputedI3 = await deliver(signedEvent("charge.dispute.created", { id: disputeI3, object: "dispute" }));
  check(
    "CI-11-01 C.9: after the family purge (claim and finish under service_role), a refund and a dispute are still recorded on the kept financial traces; no resurrection",
    "finished:service_role|0|finished:service_role|0|200|refunded|200|disputed|avis|true|avis|true",
    `${purgedI2}|${purgedI3}|${refundedI2}|${await q(`select financial_state from commerce_payments where payment_intent_id='${piI2}';`)}|${disputedI3}|${await q(`select financial_state from commerce_payments where payment_intent_id='${piI3}';`)}|${await access(mi2)}|${await access(mi3)}`,
  );

  // C.10 — traces commerciales conservées après la purge.
  check(
    "CI-11-01 C.10: after the purge the order, payments, financial objects, ledger and incidents are kept and cannot be removed",
    "1|1|1|payment:succeeded:11900,refund:succeeded:11900|1|true",
    `${await q(`select count(*) from commerce_orders where id='${oi2}';`)}|${await q(`select count(*) from commerce_payments where order_id='${oi2}';`)}|${await financialObjects(oi2)}|${await q(`select string_agg(entry_type||':'||object_status||':'||amount_cents, ',' order by id) from commerce_ledger_entries where order_id='${oi2}';`)}|${await q(`select count(*) from commerce_incidents where order_id='${oi2}' and incident_type='deleted_memorial_payment';`)}|${await deleteRefused(oi2)}`,
  );

  // C.11 — aucun réveil par un événement Stripe ancien.
  const upgradesBeforeI11 = `${await upgrades(mi1)}|${await upgrades(mi2)}`;
  const oldCreated = nowSec() - 20 * 86_400;
  const oldI1 = await deliver(signedEvent("checkout.session.completed", { id: si1, object: "checkout.session" }, { created: oldCreated }));
  const oldI2 = await deliver(signedEvent("checkout.session.completed", { id: si2, object: "checkout.session" }, { created: oldCreated }));
  const oldI7 = await deliver(signedEvent("checkout.session.expired", { id: si7, object: "checkout.session" }, { created: oldCreated }));
  check(
    "CI-11-01 C.11: old Stripe events replayed after closure reactivate nothing (closed memorials stay closed, no new upgrade, states unchanged)",
    `200|200|200|${upgradesBeforeI11}|${upgradesBeforeI11}|complet|true|avis|true|avis|true|granted|refused_deleted|expired`,
    `${oldI1}|${oldI2}|${oldI7}|${upgradesBeforeI11}|${await upgrades(mi1)}|${await upgrades(mi2)}|${await access(mi1)}|${await access(mi2)}|${await access(mi7)}|${(await state(oi1)).split("|")[1]}|${(await state(oi2)).split("|")[1]}|${(await state(oi7)).split("|")[0]}`,
  );

  // ---------------------------------------------------------------- 10-C.1-C : parcours familial
  // Le service familial réel (createFamilyCommerce) sur le moteur reçu, le
  // Stripe simulé et les VRAIES fonctions SQL : départ, retour navigateur,
  // conversion, annulation, reprise, sécurité. Le retour n'est jamais une
  // preuve : seul le traitement unifié (re-lecture chez Stripe) accorde.
  let trafficOpen = true;
  const family = createFamilyCommerce({ environment: ENV, checkout, repository, sync, trafficAllowed: () => trafficOpen });
  const fstart = async (memorial: string, owner?: string) => {
    tick();
    const input = await startInput(memorial, owner);
    return family.start(input.ownerId, memorial, input.presented && { version: input.presented.version, amountMinor: input.presented.amountCents });
  };
  const fview = async (memorial: string, context: "space" | "return" = "space") => {
    const status = await family.status(await ownerOf(memorial), memorial, context);
    return status ? `${status.view}:${status.canStart}` : "null";
  };
  /** Retour navigateur : « vue:jamais publié ». */
  const freturn = async (owner: string, session: string) => {
    tick();
    const result = await family.returnFromCheckout(owner, session);
    return result.kind === "state" ? `${result.status.view}:${result.status.neverPublished}` : result.kind;
  };
  const retrievals = () => fake.calls.retrieveCheckoutSession ?? 0;
  const memorialState = (memorial: string) => q(`select status||'|'||access_level||'|'||(voluntarily_withdrawn_at is not null)||'|'||(complete_pending_publication) from memorials where id='${memorial}';`);

  // F1 — brouillon : départ, double clic concurrent, reprise.
  const f1 = nextMemorial();
  check("C1C E2E: a fresh draft reads free, the complete offer can be chosen", "free:true", await fview(f1));
  const createsF1 = fake.calls.createCheckoutSession ?? 0;
  const [f1a, f1b] = await Promise.all([fstart(f1), fstart(f1)]);
  const of1 = await orderOf(f1);
  const sf1 = await sessionOf(of1);
  const kinds = [f1a.kind, f1b.kind].sort().join(",");
  check(
    "C1C E2E: a double click (two concurrent starts) creates ONE order and at most one session; each click gets the same URL or « pending »",
    `1|1|true`,
    `${await q(`select count(*) from commerce_orders where memorial_id='${f1}';`)}|${(fake.calls.createCheckoutSession ?? 0) - createsF1}|${kinds === "redirect,redirect" ? ("url" in f1a && "url" in f1b && f1a.url === f1b.url) : kinds === "pending,redirect"}`,
  );
  const f1c = await fstart(f1);
  check("C1C E2E: an engaged attempt is found again (resume from the space or another device), hosted Stripe URL only", `redirect|https://checkout.stripe.com/c/pay/${sf1}`, `${f1c.kind}|${"url" in f1c ? f1c.url : "-"}`);
  check("C1C E2E: while the session is open the space offers to resume, nothing granted", "not_finalized:true|avis|false", `${await fview(f1)}|${(await access(f1)).split("|")[0]}|${(await access(f1)).split("|")[1]}`);
  check("C1C E2E: a return WITHOUT payment is never a proof: not finalized, no right", "not_finalized:true|open|pending|avis", `${await freturn(await ownerOf(f1), sf1)}|${(await state(of1)).split("|").slice(0, 2).join("|")}|${(await access(f1)).split("|")[0]}`);
  const fcancel = await family.status(await ownerOf(f1), f1, "return");
  check(
    "C1C E2E: the cancel page only reads: the session stays open, the order and the draft are kept, nothing expired nor created",
    "not_finalized|open|open|1|draft",
    `${fcancel?.view}|${fake.session(sf1).status}|${(await state(of1)).split("|")[0]}|${await q(`select count(*) from commerce_orders where memorial_id='${f1}';`)}|${await q(`select status from memorials where id='${f1}';`)}`,
  );
  // Paiement : retour navigateur SEUL (le webhook n'arrive pas) — le retour converge par le traitement unifié.
  fake.pay(sf1);
  const retrievalsF1 = retrievals();
  check(
    "C1C E2E: return after payment confirms through the unified path (Stripe re-read), never published -> no auto-publication, 10 years pending first publication",
    "confirmed:true|paid|granted|draft|complet|false|true|true",
    `${await freturn(await ownerOf(f1), sf1)}|${(await state(of1)).split("|").slice(0, 2).join("|")}|${await memorialState(f1)}|${retrievals() > retrievalsF1}`,
  );
  check("C1C E2E: the later webhook converges without a second grant", `200|1|confirmed:false`, `${await deliver(sessionEvent("checkout.session.completed", sf1))}|${await upgrades(f1)}|${await fview(f1)}`);
  const f1again = await fstart(f1);
  check("C1C E2E: already paid: choosing again answers « already complete », no new order", "already_complete|1", `${f1again.kind}|${await q(`select count(*) from commerce_orders where memorial_id='${f1}';`)}`);

  // F2 — retour et webhook concurrents.
  const f2 = nextMemorial();
  await fstart(f2);
  const of2 = await orderOf(f2);
  const sf2 = await sessionOf(of2);
  fake.pay(sf2);
  const [deliveredF2, returnedF2] = await Promise.all([deliver(sessionEvent("checkout.session.completed", sf2)), freturn(await ownerOf(f2), sf2)]);
  check(
    "C1C E2E: webhook and browser return racing: one grant, one upgrade, one ledger payment",
    "200|confirmed:true|granted|1|1",
    `${deliveredF2}|${returnedF2.startsWith("confirmed") || returnedF2.startsWith("verifying") ? "confirmed:true" : returnedF2}|${(await state(of2)).split("|")[1]}|${await upgrades(f2)}|${await q(`select count(*) from commerce_ledger_entries where order_id='${of2}' and entry_type='payment';`)}`,
  );

  // F3 — sécurité du retour : autre famille, session forgée, environnement.
  const familyStranger = await ownerOf(nextMemorial());
  const retrievalsF3 = retrievals();
  check(
    "C1C E2E: another family's session, a forged id, a live id in test, an injection: unknown, and Stripe is never asked",
    "unknown|unknown|unknown|unknown|unknown|0",
    `${await freturn(familyStranger, sf2)}|${await freturn(await ownerOf(f2), "cs_test_Forged000000000")}|${await freturn(await ownerOf(f2), sf2.replace("cs_test_", "cs_live_"))}|${await freturn(await ownerOf(f2), `${sf2}' or '1'='1`)}|${await freturn("not-a-uuid", sf2)}|${retrievals() - retrievalsF3}`,
  );
  check(
    "C1C E2E: another family's tribute, a forged memorial id: the start is refused, no order created",
    "refused|refused|refused|0",
    `${(await fstart(f2, familyStranger)).kind}|${(await fstart(randomUUID(), await ownerOf(f2))).kind}|${(await family.start(await ownerOf(f2), "x' or 1=1", null)).kind}|${await q(`select count(*) from commerce_orders where owner_id='${familyStranger}';`)}`,
  );

  // F4 — paiement différé puis échec ; F5 — expiration puis reprise.
  const f4 = nextMemorial();
  await fstart(f4);
  const of4 = await orderOf(f4);
  const sf4 = await sessionOf(of4);
  fake.pay(sf4, { deferred: true });
  check("C1C E2E: deferred payment: « being confirmed », no right, no new attempt offered", "deferred:true|avis|deferred:false|pending", `${await freturn(await ownerOf(f4), sf4)}|${(await access(f4)).split("|")[0]}|${await fview(f4)}|${(await fstart(f4)).kind}`);
  fake.settleDeferred(sf4, false);
  await deliver(sessionEvent("checkout.session.async_payment_failed", sf4));
  check("C1C E2E: deferred payment failed: the return says failed, the space offers the complete offer again, draft untouched", "failed:true|free:true|avis|draft", `${await freturn(await ownerOf(f4), sf4)}|${await fview(f4)}|${(await access(f4)).split("|")[0]}|${await q(`select status from memorials where id='${f4}';`)}`);
  const f4retry = await fstart(f4);
  check("C1C E2E: after a failure a new attempt opens a NEW hosted session", `redirect|true`, `${f4retry.kind}|${"url" in f4retry && !f4retry.url.endsWith(sf4)}`);

  const f5 = nextMemorial();
  await fstart(f5);
  const of5 = await orderOf(f5);
  const sf5 = await sessionOf(of5);
  fake.expireNow(sf5);
  await deliver(sessionEvent("checkout.session.expired", sf5));
  check("C1C E2E: expired session: return says not finalized, space back to free, tribute kept", "not_finalized:true|free:true|expired|draft", `${await freturn(await ownerOf(f5), sf5)}|${await fview(f5)}|${(await state(of5)).split("|")[0]}|${await q(`select status from memorials where id='${f5}';`)}`);
  const f5retry = await fstart(f5);
  check("C1C E2E: resume after expiry: a new session, the expired one is never reused", "redirect|true", `${f5retry.kind}|${"url" in f5retry && !f5retry.url.endsWith(sf5)}`);

  // F6 — hommage fermé pendant le paiement.
  const f6 = nextMemorial();
  await fstart(f6);
  const of6 = await orderOf(f6);
  const sf6 = await sessionOf(of6);
  const closedF6 = await closeMemorial(f6);
  fake.pay(sf6);
  check(
    "C1C E2E: tribute closed during payment: the return reads closed, no right granted, no resurrection; a new start is closed",
    "closed|closed:false|avis|true|refused_deleted|closed",
    `${closedF6}|${await freturn(await ownerOf(f6), sf6)}|${await access(f6)}|${(await state(of6)).split("|")[1]}|${(await fstart(f6)).kind}`,
  );

  // F7 — publié gratuit puis converti ; retiré puis converti.
  const [fpub, fwd] = published;
  const slugBefore = await q(`select slug||'|'||id from memorials where id='${fpub}';`);
  const fpubStart = await fstart(fpub);
  const ofpub = await orderOf(fpub);
  const sfpub = await sessionOf(ofpub);
  fake.pay(sfpub);
  check(
    "C1C E2E: published free tribute converted: same id and URL, still published, complete",
    `redirect|confirmed:false|${slugBefore}|published|complet|false|false`,
    `${fpubStart.kind}|${await freturn(await ownerOf(fpub), sfpub)}|${await q(`select slug||'|'||id from memorials where id='${fpub}';`)}|${await memorialState(fpub)}`,
  );
  await fstart(fwd);
  const ofwd = await orderOf(fwd);
  const sfwd = await sessionOf(ofwd);
  fake.pay(sfwd);
  check(
    "C1C E2E: withdrawn tribute converted: complete, STAYS private until republished",
    "confirmed:false|complet|true|f",
    `${await freturn(await ownerOf(fwd), sfwd)}|${(await memorialState(fwd)).split("|").slice(1, 3).join("|")}|${await q(`select memorial_publicly_visible_v1(id, now()) from memorials where id='${fwd}';`)}`,
  );

  // F8 — incident bloquant : vérification complémentaire, aucune nouvelle tentative.
  const f8 = nextMemorial();
  await fstart(f8);
  const of8 = await orderOf(f8);
  const sf8 = await sessionOf(of8);
  fake.pay(sf8, { amount: 100 });
  await deliver(sessionEvent("checkout.session.completed", sf8));
  check(
    "C1C E2E: incompatible payment: « needs verification », no right, no new attempt (a retry only says « being verified »), no refund announced",
    "review:true|review:false|avis|verifying",
    `${await freturn(await ownerOf(f8), sf8)}|${await fview(f8)}|${(await access(f8)).split("|")[0]}|${(await fstart(f8)).kind}`,
  );

  // F9 — barrière de restauration du Chef 11 : tout est fermé, Stripe n'est jamais appelé.
  const f9 = nextMemorial();
  trafficOpen = false;
  const callsF9 = fake.totalCalls();
  check(
    "C1C E2E: restore barrier not released: start and return are unavailable, no order, no provider call",
    "unavailable|unavailable|0|0",
    `${(await fstart(f9)).kind}|${await freturn(await ownerOf(f2), sf2)}|${await q(`select count(*) from commerce_orders where memorial_id='${f9}';`)}|${fake.totalCalls() - callsF9}`,
  );
  trafficOpen = true;

  // ---------------------------------------------------------------- confidentialité
  const journal = await q("select coalesce(string_agg(row_to_json(w)::text, ' '),'') from stripe_webhook_events w;");
  const output = logs.join("\n");
  check(
    "C1B E2E: no secret, no email, no event body in the journal or in the logs",
    "false|false|false|false",
    `${journal.includes(SECRET) || output.includes(SECRET) || output.includes(PREVIOUS_SECRET)}|${/@/.test(journal) || /@/.test(output)}|${journal.includes('"api_version"')}|${output.includes(config.restrictedKey)}`,
  );
  consoleLog(`INFO\tprovider calls ${fake.totalCalls()}, log lines ${logs.length}`);
}

async function deleteRefused(order: string): Promise<boolean> {
  try {
    await q(`delete from commerce_orders where id='${order}';`);
    return false;
  } catch {
    return true;
  }
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    consoleLog(`CHECK\tC1B E2E runner completed\tok\tcrashed: ${error instanceof Error ? error.message : "unknown"}`);
    process.exit(1);
  },
);
