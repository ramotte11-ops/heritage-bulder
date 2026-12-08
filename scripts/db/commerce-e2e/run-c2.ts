import { randomUUID } from "node:crypto";
import { createFamilyCommerce } from "../../../lib/commerce/family/family-commerce";
import { createPriceManager, type ManagerResult } from "../../../lib/commerce/pricing/price-manager";
import { createSupabasePriceRegistry } from "../../../lib/commerce/pricing/price-registry";
import { createCheckoutService } from "../../../lib/commerce/stripe/checkout-service";
import { createSupabaseCommerceRepository } from "../../../lib/commerce/stripe/commerce-repository";
import type { CommerceCheckoutConfig } from "../../../lib/commerce/stripe/config";
import { FakeStripe } from "../../../lib/commerce/stripe/fake-provider";
import { createPaymentSync } from "../../../lib/commerce/stripe/payment-sync";
import { PaymentProviderError } from "../../../lib/commerce/stripe/provider";
import { createPsql, createPsqlSupabaseClient } from "./psql-client";

/**
 * Chef 10, 10-C.2 — recette de bout en bout du changement de tarif, SANS
 * Stripe : le gestionnaire réel (price-manager), le registre réel (fonctions
 * SQL de la base jetable), le parcours familial et le service Checkout réels,
 * sur l'adaptateur Stripe SIMULÉ. Montants FICTIFS (119 → 129 → 119).
 *
 * Lancée par scripts/db/commerce-contract.sh APRÈS la recette C1B-E2E, sur la
 * même base : celle-ci a amorcé le registre (`price_SimHeritage`, 119 €
 * fictifs, pointeur `sim_heritage_lookup`). Chaque vérification est imprimée
 * « CHECK<TAB>description<TAB>attendu<TAB>obtenu ».
 */

const psql = createPsql(required("COMMERCE_E2E_PSQL"));
const memorials = required("COMMERCE_C2_MEMORIALS").split(/\s+/).filter(Boolean);
const ENV = "test" as const;
const PRODUCT_ID = "prod_SimHeritage";
const POINTER = "sim_heritage_lookup";
const ADMIN = randomUUID();

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing ${name}`);
  return value;
}

const consoleLog = console.log;
const logs: string[] = [];
function check(description: string, expected: string, actual: string): void {
  consoleLog(`CHECK\t${description}\t${expected}\t${actual}`);
}

const nowSec = () => Math.floor(Date.now() / 1000);
const fake = new FakeStripe({ nowSeconds: nowSec(), idNamespace: "C2" });
// Le même état chez « Stripe » que celui laissé par la recette C1B-E2E.
fake.addPrice({ id: "price_SimHeritage", productId: PRODUCT_ID }, POINTER);
const tick = () => fake.setNow(nowSec());

const client = createPsqlSupabaseClient(psql);
const repository = createSupabaseCommerceRepository(client, ENV);
const registry = createSupabasePriceRegistry(client, ENV);
const sync = createPaymentSync({ provider: fake, repository, environment: ENV, now: Date.now });
const config: CommerceCheckoutConfig = {
  environment: ENV, restrictedKey: "rk_test_SimulatedOnly0000", productId: PRODUCT_ID, pointerLookupKey: POINTER, siteOrigin: "https://heritage.test",
};
const checkout = createCheckoutService({ config, provider: fake, repository, sync });
const family = createFamilyCommerce({ environment: ENV, checkout, repository, sync, trafficAllowed: () => true });
const manager = createPriceManager({ registry, provider: fake, environment: ENV, productId: PRODUCT_ID, pointerLookupKey: POINTER });

const q = (sql: string) => psql.query(sql);
const allow = async () => true;
let memorialIndex = 0;
function nextMemorial(): string {
  const id = memorials[memorialIndex];
  memorialIndex += 1;
  if (!id) throw new Error("not enough c2 memorials");
  return id;
}
const ownerOf = (memorial: string) => q(`select owner_id from memorials where id='${memorial}';`);
const orderOf = (memorial: string) => q(`select id from commerce_orders where memorial_id='${memorial}' order by created_at desc limit 1;`);
const sessionOf = (order: string) => q(`select coalesce(checkout_session_id,'-') from commerce_orders where id='${order}';`);
const orderFacts = (order: string) => q(`select payment_state||'|'||grant_state||'|'||unit_amount_cents||'|'||price_version from commerce_orders where id='${order}';`);
const orderCount = (memorial: string) => q(`select count(*) from commerce_orders where memorial_id='${memorial}';`);
const accessOf = (memorial: string) => q(`select access_level from memorials where id='${memorial}';`);
const active = async () => {
  const a = await registry.readActive();
  return a === null ? "none" : `${a.amountCents}`;
};
/** Ce que la famille voit, puis ce qu'elle présente au clic. */
async function shown(memorial: string) {
  return (await family.quote(await ownerOf(memorial), memorial))?.applicable ?? null;
}
async function choose(memorial: string, presented: { version: string; amountMinor: number } | null) {
  tick();
  return family.start(await ownerOf(memorial), memorial, presented);
}
const kind = (r: { kind: string }) => r.kind;
const outcomeOf = (r: ManagerResult) => (r.status === "ok" ? `${r.status}:${r.change.state}` : `${r.status}:${"reason" in r ? r.reason : ""}`);

/** Préparer puis confirmer un changement, comme l'administration le ferait. */
async function changeTo(amountCents: number): Promise<{ prepared: ManagerResult; activated: ManagerResult | null }> {
  const prepared = await manager.prepare(ADMIN, { requestId: randomUUID(), source: "create", amountCents }, allow);
  if (prepared.status !== "ok" || prepared.change.confirmation === null) return { prepared, activated: null };
  const activated = await manager.activate(ADMIN, prepared.change.versionId, prepared.change.confirmation, allow);
  return { prepared, activated };
}

async function main(): Promise<void> {
  console.log = (...args: unknown[]) => logs.push(args.map(String).join(" "));
  console.info = console.log;
  console.warn = console.log;
  console.error = console.log;

  // ------------------------------------------------------------ 119 initial
  // Amorcé par la recette C1B-E2E ; lancée seule, cette recette amorce elle-même (adoption).
  if ((await registry.readActive()) === null) {
    const adopted = await manager.prepare(ADMIN, { requestId: randomUUID(), source: "adopt" }, allow);
    if (adopted.status === "ok" && adopted.change.confirmation) await manager.activate(ADMIN, adopted.change.versionId, adopted.change.confirmation, allow);
  }
  const initial = await registry.readActive();
  const v119 = initial?.versionId ?? "";
  const mA = nextMemorial();
  const seenA = await shown(mA);
  const inspect0 = await manager.inspect();
  check("C2 E2E: initial price 119 (fictitious) is the registry's active version, coherent with the Stripe pointer",
    "11900|11900|coherent", `${initial?.amountCents}|${seenA?.amountMinor}|${inspect0.status}`);

  // Commande ouverte AVANT le changement, au tarif 119.
  const rA = await choose(mA, seenA);
  const oA = await orderOf(mA);
  check("C2 E2E: an order opened before the change is engaged at 119 with the version snapshot",
    `redirect|open|pending|11900|pv:${v119}`, `${kind(rA)}|${await orderFacts(oA)}`);

  // ------------------------------------------------------------ préparation 129
  const requestId = randomUUID();
  const callsBefore = fake.calls.createPrice ?? 0;
  const p129 = await manager.prepare(ADMIN, { requestId, source: "create", amountCents: 12_900 }, allow);
  const c129 = p129.status === "ok" ? p129.change : null;
  const created = c129?.stripePriceRef ? fake.price(c129.stripePriceRef) : null;
  check("C2 E2E: preparing 129 creates a NEW Stripe price (one-time, EUR, tax inclusive, own lookup key) and verifies it",
    "ok:verified|1|12900|eur|inclusive|one_time|true",
    `${outcomeOf(p129)}|${(fake.calls.createPrice ?? 0) - callsBefore}|${created?.unitAmount}|${created?.currency}|${created?.taxBehavior}|${created?.type}|${created?.lookupKey === c129?.stripeLookupKey}`);
  const mB = nextMemorial();
  check("C2 E2E: a prepared (not yet activated) price is never exposed: displays and pointer stay at 119",
    `11900|11900|price_SimHeritage`, `${await active()}|${(await shown(mB))?.amountMinor}|${fake.designated(POINTER)}`);

  const again = await manager.prepare(ADMIN, { requestId, source: "create", amountCents: 12_900 }, allow);
  const other = await manager.prepare(ADMIN, { requestId: randomUUID(), source: "create", amountCents: 13_900 }, allow);
  check("C2 E2E: double preparation is idempotent (same change), a concurrent other change is refused",
    `ok:${c129?.versionId}|refused:change_in_progress|${(fake.calls.createPrice ?? 0) - callsBefore}`,
    `${again.status}:${again.status === "ok" ? again.change.versionId : ""}|${outcomeOf(other)}|${(fake.calls.createPrice ?? 0) - callsBefore}`);

  const invalid = await Promise.all([119.5, 50, 0, 2_000_000].map((amount) => manager.prepare(ADMIN, { requestId: randomUUID(), source: "create", amountCents: amount }, allow)));
  const usd = await q(`set role service_role; select prepare_commerce_price_change_v1('test','${ADMIN}','${randomUUID()}','create',12900,'usd','${PRODUCT_ID}',null,null);`).catch((e: { sqlstate?: string }) => `error:${e.sqlstate}`);
  check("C2 E2E: invalid amounts (float, below/above bounds) and a non-EUR currency are refused",
    "refused:invalid_amount|refused:invalid_amount|refused:invalid_amount|refused:invalid_amount|error:22023",
    `${invalid.map(outcomeOf).join("|")}|${usd}`);

  // ------------------------------------------------------------ activation 129
  const wrongConfirm = await manager.activate(ADMIN, c129!.versionId, "0".repeat(64), allow);
  const stillOld = await active();
  const act129 = await manager.activate(ADMIN, c129!.versionId, c129!.confirmation!, allow);
  check("C2 E2E: activation needs the exact confirmation; then the pointer moves, is re-read, and 129 becomes active",
    `refused:confirmation_mismatch|11900|ok:active|12900|${c129?.stripePriceRef}`,
    `${outcomeOf(wrongConfirm)}|${stillOld}|${outcomeOf(act129)}|${await active()}|${fake.designated(POINTER)}`);
  const doubleConfirm = await manager.activate(ADMIN, c129!.versionId, c129!.confirmation!, allow);
  check("C2 E2E: a double confirmation is harmless (already active, one active version, history kept)",
    "ok|already_active|1|retired",
    `${doubleConfirm.status}|${doubleConfirm.status === "ok" ? doubleConfirm.outcome : ""}|${await q("select count(*) from commerce_price_versions where environment='test' and state='active';")}|${await q(`select state from commerce_price_versions where id='${v119}';`)}`);
  check("C2 E2E: every step is historized and audited (transitions + admin audit events), append-only",
    "t|t|t",
    `${(await q(`select count(*)>=4 from commerce_price_transitions where version_id='${c129!.versionId}';`))}|${await q(`select count(*)>=2 from admin_audit_events where action like 'commerce.price.%' and target_id='${c129!.versionId}';`)}|${await q(`select (select count(*) from commerce_price_transitions where version_id='${v119}' and to_state='retired')=1;`)}`);

  // ------------------------------------------------------------ affichages après changement
  const mC = nextMemorial();
  check("C2 E2E: displays follow the active version (new family: 129) while the engaged order keeps its snapshot (119)",
    "12900|11900", `${(await shown(mC))?.amountMinor}|${(await shown(mA))?.amountMinor}`);

  // Prix vu périmé : la famille a vu 119, le prix est devenu 129, elle clique.
  const stale = await choose(mC, { version: `pv:${v119}`, amountMinor: 11_900 });
  const staleOrders = await orderCount(mC);
  const confirmed = stale.kind === "price_changed" ? await choose(mC, stale.price) : stale;
  const oC = await orderOf(mC);
  check("C2 E2E: a stale displayed price is never charged silently: price_changed, nothing engaged, then re-confirmed at 129",
    `price_changed|12900|0|redirect|open|pending|12900|pv:${c129?.versionId}`,
    `${stale.kind}|${stale.kind === "price_changed" ? stale.price.amountMinor : ""}|${staleOrders}|${kind(confirmed)}|${await orderFacts(oC)}`);
  check("C2 E2E: the new Checkout session uses the new Stripe price",
    `${c129?.stripePriceRef}|12900`, `${fake.session(await sessionOf(oC)).lineItems?.items[0]?.priceId}|${fake.session(await sessionOf(oC)).amountTotal}`);

  // Paiement tardif au prix historique : jamais rejeté.
  const sA = await sessionOf(oA);
  check("C2 E2E: the session opened at 119 is still the one offered to its family (its snapshot is respected)",
    `redirect|${sA}`, `${kind(await choose(mA, { version: `pv:${v119}`, amountMinor: 11_900 }))}|${await sessionOf(await orderOf(mA))}`);
  fake.pay(sA);
  await sync.syncSession(sA, "webhook");
  check("C2 E2E: a valid payment at the historical price after the change is accepted and grants (late payment)",
    `paid|granted|11900|pv:${v119}|complet`, `${await orderFacts(oA)}|${await accessOf(mA)}`);

  // Session expirée au prix historique : la reprise passe au tarif courant, après reconfirmation.
  const mD = nextMemorial();
  await choose(mD, (await shown(mD)) as { version: string; amountMinor: number });
  const oD = await orderOf(mD);
  fake.expireNow(await sessionOf(oD));
  await sync.syncSession(await sessionOf(oD), "webhook");
  check("C2 E2E: expiry of a session is recorded; the next display is the current active price",
    "expired|12900", `${(await orderFacts(oD)).split("|")[0]}|${(await shown(mD))?.amountMinor}`);

  // ------------------------------------------------------------ garde de la base
  const forged = await q(`set role service_role; select begin_checkout_order_v1('test','${await ownerOf(mB)}','${mB}','{"price_id":"price_SimHeritage","product_id":"${PRODUCT_ID}","unit_amount":11900,"currency":"eur","tax_behavior":"inclusive","version":"pv:${v119}"}'::jsonb,'https://heritage.test/ok','https://heritage.test/cancel');`).catch((e: { sqlstate?: string }) => `error:${e.sqlstate}`);
  check("C2 E2E: the database refuses any new order not at the active version, whatever the path (direct v1 call)",
    "error|0", `${forged.startsWith("error:") ? "error" : forged}|${await orderCount(mB)}`);

  // ------------------------------------------------------------ retour à 119
  const ret = await manager.prepare(ADMIN, { requestId: randomUUID(), source: "reuse", amountCents: 11_900, reuseVersionId: v119 }, allow);
  const retChange = ret.status === "ok" ? ret.change : null;
  const createsBeforeReturn = fake.calls.createPrice ?? 0;
  const retAct = retChange?.confirmation ? await manager.activate(ADMIN, retChange.versionId, retChange.confirmation, allow) : ret;
  check("C2 E2E: return to 119 is a NEW historized decision reusing the old Stripe price after re-verification",
    `ok:active|reuse|price_SimHeritage|${v119}|0|11900|price_SimHeritage`,
    `${outcomeOf(retAct)}|${retChange?.source}|${retChange?.stripePriceRef}|${retChange?.reusesVersionId}|${(fake.calls.createPrice ?? 0) - createsBeforeReturn}|${await active()}|${fake.designated(POINTER)}`);
  check("C2 E2E: history is intact (119 retired, 129 retired, new 119 active) and no order was rewritten",
    `retired|retired|active|paid|granted|11900|pv:${v119}|open|pending|12900|pv:${c129?.versionId}`,
    `${await q(`select state from commerce_price_versions where id='${v119}';`)}|${await q(`select state from commerce_price_versions where id='${c129?.versionId}';`)}|${await q(`select state from commerce_price_versions where id='${retChange?.versionId}';`)}|${await orderFacts(oA)}|${await orderFacts(oC)}`);
  check("C2 E2E: displays are back to 119 for a new family; the 129 session keeps its own snapshot",
    "11900|12900", `${(await shown(mB))?.amountMinor}|${(await shown(mC))?.amountMinor}`);

  // Réutilisation non éligible : jamais active, ou prix Stripe devenu indisponible.
  const failedVersion = await manager.prepare(ADMIN, { requestId: randomUUID(), source: "create", amountCents: 14_900 }, allow);
  if (failedVersion.status === "ok") await manager.abandon(ADMIN, failedVersion.change.versionId, "recette", allow);
  const neverActive = failedVersion.status === "ok"
    ? await manager.prepare(ADMIN, { requestId: randomUUID(), source: "reuse", amountCents: 14_900, reuseVersionId: failedVersion.change.versionId }, allow)
    : failedVersion;
  fake.setPriceActive(c129!.stripePriceRef!, false);
  const archived = await manager.prepare(ADMIN, { requestId: randomUUID(), source: "reuse", amountCents: 12_900, reuseVersionId: c129!.versionId }, allow);
  fake.setPriceActive(c129!.stripePriceRef!, true);
  check("C2 E2E: an old Stripe price is never blindly reactivated: never-active refused, archived one fails verification; 119 stays",
    `refused:reuse_not_eligible|ok:failed|price_inactive|11900`,
    `${outcomeOf(neverActive)}|${outcomeOf(archived)}|${archived.status === "ok" ? (archived.issues ?? []).join(",") : ""}|${await active()}`);

  // ------------------------------------------------------------ pannes fournisseur
  fake.inject("createPrice", new PaymentProviderError("definitive", "invalid_request_error", 400));
  const refusedCreate = await manager.prepare(ADMIN, { requestId: randomUUID(), source: "create", amountCents: 13_900 }, allow);
  check("C2 E2E: a definitive provider refusal fails the change; the active price is unchanged",
    "ok:failed|11900", `${outcomeOf(refusedCreate)}|${await active()}`);

  fake.inject("createPrice", new PaymentProviderError("ambiguous", "api_connection_error"), true);
  const lost = await manager.prepare(ADMIN, { requestId: randomUUID(), source: "create", amountCents: 13_900 }, allow);
  const lostChange = lost.status === "ok" ? lost.change : null;
  const createdSoFar = fake.calls.createPrice ?? 0;
  const resumed = lostChange ? await manager.synchronize(ADMIN, lostChange.versionId, allow) : lost;
  const sameKeyPrices = lostChange ? (await fake.findPricesByLookupKey(lostChange.stripeLookupKey)).length : -1;
  check("C2 E2E: a lost provider response is never taken as failure: unknown, then an idempotent replay verifies the SAME price",
    "ok:provider_unknown|ok:verified|1|1",
    `${outcomeOf(lost)}|${outcomeOf(resumed)}|${(fake.calls.createPrice ?? 0) - createdSoFar}|${sameKeyPrices}`);
  if (resumed.status === "ok") await manager.abandon(ADMIN, resumed.change.versionId, "recette", allow);

  fake.inject("createPrice", new PaymentProviderError("ambiguous", "api_connection_error"), true);
  const late = await manager.prepare(ADMIN, { requestId: randomUUID(), source: "create", amountCents: 13_900 }, allow);
  const lateChange = late.status === "ok" ? late.change : null;
  // Banc seulement : l'horloge de la fenêtre d'idempotence est avancée (déclencheurs de garde neutralisés pour CETTE écriture).
  await q(`set session_replication_role = replica; update commerce_price_versions set provider_replay_deadline = now() - interval '1 second' where id='${lateChange?.versionId}';`);
  const createsAtClose = fake.calls.createPrice ?? 0;
  const recovered = lateChange ? await manager.synchronize(ADMIN, lateChange.versionId, allow) : late;
  check("C2 E2E: after the idempotency window, recovery goes through the version's own lookup key (no second creation)",
    "ok:verified|0", `${outcomeOf(recovered)}|${(fake.calls.createPrice ?? 0) - createsAtClose}`);

  // ------------------------------------------------------------ interruption d'activation
  const lateRead = lateChange ? await registry.readChange(lateChange.versionId) : null;
  // La référence Stripe n'est connue qu'après la reprise : relue en base.
  const lateRef = lateRead?.change.stripePriceRef ?? "-";
  fake.inject("designatePrice", new PaymentProviderError("ambiguous", "api_connection_error"), true);
  const cut = lateRead?.change.confirmation ? await manager.activate(ADMIN, lateRead.change.versionId, lateRead.change.confirmation, allow) : recovered;
  const mE = nextMemorial();
  const during = await choose(mE, await shown(mE));
  check("C2 E2E: activation interrupted after the pointer moved: pending; purchase meanwhile UNAVAILABLE (never an unverified amount)",
    `pending:pointer_unknown|activating|11900|unavailable|0`,
    `${outcomeOf(cut)}|${await q(`select state from commerce_price_versions where id='${lateChange?.versionId}';`)}|${await active()}|${kind(during)}|${await orderCount(mE)}`);
  const resumedAct = lateChange ? await manager.resumeActivation(ADMIN, lateChange.versionId, allow) : cut;
  const resumedTwice = lateChange ? await manager.resumeActivation(ADMIN, lateChange.versionId, allow) : cut;
  check("C2 E2E: resuming completes the activation exactly once (idempotent)",
    "ok:active|ok|already_active|13900",
    `${outcomeOf(resumedAct)}|${resumedTwice.status}|${resumedTwice.status === "ok" ? resumedTwice.outcome : ""}|${await active()}`);
  const after = await choose(mE, await shown(mE));
  check("C2 E2E: once resumed, purchase is available again at the active price", "redirect|13900",
    `${kind(after)}|${(await orderFacts(await orderOf(mE))).split("|")[2]}`);

  // Désignation refusée (non exécutée) : retour automatique, l'ancien tarif reste.
  const { prepared: pRefused } = await (async () => {
    const prepared = await manager.prepare(ADMIN, { requestId: randomUUID(), source: "reuse", amountCents: 11_900, reuseVersionId: retChange!.versionId }, allow);
    return { prepared };
  })();
  fake.inject("designatePrice", new PaymentProviderError("definitive", "invalid_request_error", 400));
  const refusedAct = pRefused.status === "ok" && pRefused.change.confirmation ? await manager.activate(ADMIN, pRefused.change.versionId, pRefused.change.confirmation, allow) : pRefused;
  check("C2 E2E: a refused pointer move cancels the activation: back to verified, 139 (fictitious) still active and sold",
    `refused:pointer_refused|verified|13900|${lateRef}`,
    `${outcomeOf(refusedAct)}|${pRefused.status === "ok" ? await q(`select state from commerce_price_versions where id='${pRefused.change.versionId}';`) : ""}|${await active()}|${fake.designated(POINTER)}`);

  // Annulation explicite d'une activation interrompue.
  fake.inject("designatePrice", new PaymentProviderError("ambiguous", "api_connection_error"), true);
  const pending2 = pRefused.status === "ok" ? await manager.activate(ADMIN, pRefused.change.versionId, pRefused.change.confirmation ?? (await registry.readChange(pRefused.change.versionId))!.change.confirmation!, allow) : pRefused;
  const cancelled = pRefused.status === "ok" ? await manager.cancelActivation(ADMIN, pRefused.change.versionId, allow) : pRefused;
  check("C2 E2E: an interrupted activation can be cancelled: the pointer is put back, re-read, and the old price stays active",
    `pending:pointer_unknown|ok:verified|13900|${lateRef}`,
    `${outcomeOf(pending2)}|${outcomeOf(cancelled)}|${await active()}|${fake.designated(POINTER)}`);
  if (pRefused.status === "ok") await manager.abandon(ADMIN, pRefused.change.versionId, "recette", allow);

  // ------------------------------------------------------------ concurrence
  const c1 = await manager.prepare(ADMIN, { requestId: randomUUID(), source: "create", amountCents: 12_900 }, allow);
  const confirmation = c1.status === "ok" ? c1.change.confirmation! : "";
  const versionId = c1.status === "ok" ? c1.change.versionId : "";
  const [x, y] = await Promise.all([manager.activate(ADMIN, versionId, confirmation, allow), manager.activate(ADMIN, versionId, confirmation, allow)]);
  const results = [x, y].map((r) => (r.status === "ok" ? r.outcome : `${r.status}:${"reason" in r ? r.reason : ""}`)).sort().join(",");
  check("C2 E2E: two simultaneous confirmations: exactly one activation, never two active versions",
    "1|12900", `${await q("select count(*) from commerce_price_versions where environment='test' and state='active';")}|${await active()}`);
  consoleLog(`INFO\tconfirmations concurrentes : ${results}`);
  const [d1, d2] = await Promise.all([
    manager.prepare(ADMIN, { requestId: randomUUID(), source: "create", amountCents: 15_900 }, allow),
    manager.prepare(ADMIN, { requestId: randomUUID(), source: "create", amountCents: 16_900 }, allow),
  ]);
  const okCount = [d1, d2].filter((r) => r.status === "ok").length;
  check("C2 E2E: two simultaneous different changes: the database admits only one in flight",
    "1|1", `${okCount}|${[d1, d2].filter((r) => r.status === "refused" && r.reason === "change_in_progress").length}`);
  for (const r of [d1, d2]) if (r.status === "ok") await manager.abandon(ADMIN, r.change.versionId, "recette", allow);

  // ------------------------------------------------------------ révocation en cours d'opération
  const p2 = await manager.prepare(ADMIN, { requestId: randomUUID(), source: "create", amountCents: 11_900 }, allow);
  let n = 0;
  const revokedAfterOne = async () => (n += 1) <= 1;
  const designates = fake.calls.designatePrice ?? 0;
  const revoked = p2.status === "ok" ? await manager.activate(ADMIN, p2.change.versionId, p2.change.confirmation!, revokedAfterOne) : p2;
  check("C2 E2E: a revocation mid-operation stops before the next step (no pointer move, price unchanged)",
    "denied:|0|12900", `${outcomeOf(revoked)}|${(fake.calls.designatePrice ?? 0) - designates}|${await active()}`);
  if (p2.status === "ok") await manager.abandon(ADMIN, p2.change.versionId, "recette", allow);

  // ------------------------------------------------------------ restauration / divergence
  // Une base restaurée AVANT un changement : le registre dit 129, Stripe désigne un autre prix.
  const prior = (await registry.readActive())!.stripePriceRef;
  await fake.designatePrice(lateRef, POINTER);
  const mF = nextMemorial();
  const diverged = await choose(mF, await shown(mF));
  const inspected = await manager.inspect();
  check("C2 E2E: registry and Stripe diverge (e.g. restored database): purchase unavailable, divergence reported, nothing silently reactivated",
    "unavailable|0|divergent|12900",
    `${kind(diverged)}|${await orderCount(mF)}|${inspected.status}|${await active()}`);
  await fake.designatePrice(prior, POINTER);
  check("C2 E2E: once realigned, the active registry price is sold again", "coherent|redirect", `${(await manager.inspect()).status}|${kind(await choose(mF, await shown(mF)))}`);

  // ------------------------------------------------------------ séparation test / live
  const liveFake = new FakeStripe({ livemode: true, nowSeconds: nowSec(), idNamespace: "C2" });
  liveFake.addPrice({ id: "price_SimLive", productId: PRODUCT_ID, livemode: true });
  const liveManager = createPriceManager({ registry, provider: liveFake, environment: ENV, productId: PRODUCT_ID, pointerLookupKey: "sim_live_pointer" });
  await liveFake.designatePrice("price_SimLive", "sim_live_pointer");
  const crossed = await liveManager.prepare(ADMIN, { requestId: randomUUID(), source: "adopt" }, allow);
  const liveRegistry = createSupabasePriceRegistry(client, "live");
  const liveRead = await liveRegistry.readActive().then(() => "read").catch((e: { code?: string }) => `error:${e.code}`);
  check("C2 E2E: strict test/live separation: a live-mode Stripe price fails verification in test; the live registry is closed here",
    "ok:failed|livemode|error:environment",
    `${outcomeOf(crossed)}|${crossed.status === "ok" ? (crossed.issues ?? []).join(",") : ""}|${liveRead}`);

  // ------------------------------------------------------------ droits et confidentialité
  check("C2 E2E: price changes never touch family rights (only the paid order granted; others unchanged)",
    "complet|avis|avis|avis", `${await accessOf(mA)}|${await accessOf(mB)}|${await accessOf(mC)}|${await accessOf(mD)}`);
  const leaked = logs.filter((line) => /rk_test_|whsec_|sk_/.test(line)).length;
  check("C2 E2E: nothing sensitive in the logs", "0", `${leaked}`);
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    process.stderr.write(`c2 e2e runner failed: ${error instanceof Error ? error.message : "unknown"}\n`);
    process.exit(1);
  },
);
