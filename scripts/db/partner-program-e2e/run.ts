import { randomBytes, randomUUID } from "node:crypto";
import Stripe from "stripe";
import { createFamilyCommerce } from "../../../lib/commerce/family/family-commerce";
import type { FamilyStartResult } from "../../../lib/commerce/family/family-commerce-types";
import { createCheckoutService } from "../../../lib/commerce/stripe/checkout-service";
import { createSupabaseCommerceRepository } from "../../../lib/commerce/stripe/commerce-repository";
import { FakeStripe } from "../../../lib/commerce/stripe/fake-provider";
import { createPaymentSync } from "../../../lib/commerce/stripe/payment-sync";
import { PaymentProviderError } from "../../../lib/commerce/stripe/provider";
import { handleStripeWebhook } from "../../../lib/commerce/stripe/webhook";
import { discountedTotal } from "../../../lib/partners/offer";
import { createPartnerManager } from "../../../lib/partners/partner-manager";
import { createPartnerRepository } from "../../../lib/partners/partner-repository";
import { partnerRecoveryRef, reconcilePartnerSales } from "../../../lib/partners/runtime";
import { createPsql, createPsqlSupabaseClient } from "../commerce-e2e/psql-client";

/**
 * INFLUENCE-01 — bout en bout SANS Stripe : gestion des codes, départ vers le
 * paiement, webhook signé, commission, versement. Vrai code applicatif, VRAIES
 * fonctions SQL de la base jetable, adaptateur Stripe simulé. Lancé par
 * scripts/db/partner-program-contract.sh ; une attente non tenue arrête tout.
 */
const psql = createPsql(process.env.PARTNER_E2E_PSQL ?? "");
const client = createPsqlSupabaseClient(psql);
const ACTOR = randomUUID();
const SECRET = `whsec_${randomBytes(24).toString("hex")}`;
const out = console.log;
const logs: string[] = [];
console.error = console.warn = console.info = (...args: unknown[]) => logs.push(args.map(String).join(" "));

function check(label: string, expected: unknown, actual: unknown): void {
  const [wanted, got] = [expected, actual].map((value) => JSON.stringify(value));
  if (wanted !== got) throw new Error(`FAIL ${label} — attendu ${wanted}, obtenu ${got}`);
  out(`PASS ${label}`);
}

const now = () => Math.floor(Date.now() / 1000);
const fake = new FakeStripe({ nowSeconds: now(), idNamespace: "Inf" });
const [priceId, productId] = (await psql.query("select stripe_price_ref||'|'||stripe_product_ref from commerce_price_versions where environment='test' and state='active';")).split("|");
fake.addPrice({ id: priceId!, productId: productId! }, "sim_inf_pointer");

const repository = createSupabaseCommerceRepository(client, "test");
const partners = createPartnerRepository(client, "test", partnerRecoveryRef({}));
const manager = createPartnerManager({ repository: partners, provider: fake });
const sync = createPaymentSync({ provider: fake, repository, environment: "test", now: Date.now });
const family = createFamilyCommerce({
  environment: "test", repository, sync, trafficAllowed: () => true, partners: true,
  checkout: createCheckoutService({
    provider: fake, repository, sync,
    config: { environment: "test", restrictedKey: "rk_test_SimulatedOnly0000", productId: productId!, pointerLookupKey: "sim_inf_pointer", siteOrigin: "https://heritage.test" },
  }),
});

// Codes fictifs laissés par la recette SQL : inconnus de ce Stripe simulé.
for (const { terms_id } of await partners.promotionsToClose()) await partners.confirmPromotionClosed(terms_id);

async function tribute() {
  const memorial = await psql.query("select inf_bench.draft();");
  return { memorial, owner: await psql.query(`select owner_id from memorials where id='${memorial}';`) };
}
type Tribute = Awaited<ReturnType<typeof tribute>>;
/** Ce que l'écran a montré : tarif lu, et remise du code retenu pour cet hommage. */
async function shown({ owner, memorial }: Tribute) {
  const quote = (await repository.readFamilyQuote(owner, memorial))?.applicable;
  if (!quote) throw new Error("no price");
  const read = await partners.offer(owner, memorial);
  return {
    version: quote.version, amountMinor: quote.amountCents,
    partner: read.outcome === "offer" ? { code: read.code, totalMinor: discountedTotal(quote.amountCents, read.discount_basis_points) } : null,
  };
}
const orderOf = (memorial: string, column: string) => psql.query(`select ${column} from commerce_orders where memorial_id='${memorial}' order by created_at desc limit 1;`);
async function webhook(type: string, object: Record<string, unknown>, id = `evt_${randomBytes(12).toString("hex")}`) {
  fake.setNow(now());
  const payload = JSON.stringify({ id, object: "event", api_version: "2026-11-18.endive", created: now(), livemode: false, type, data: { object } });
  const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET, timestamp: now() });
  return (await handleStripeWebhook({ environment: "test", secrets: [SECRET], repository, sync, nowMs: Date.now }, payload, header)).status;
}
async function checkout(target: Tribute): Promise<FamilyStartResult> {
  fake.setNow(now());
  return family.start(target.owner, target.memorial, await shown(target));
}
async function buy(target: Tribute) {
  const started = await checkout(target);
  if (started.kind !== "redirect") throw new Error(`checkout ${started.kind}`);
  const session = await orderOf(target.memorial, "checkout_session_id");
  const intent = fake.pay(session);
  await webhook("checkout.session.completed", { id: session, object: "checkout.session" });
  return { session, intent };
}
const create = async (name: string, code: string) => {
  const saved = await partners.save(ACTOR, null, { display_name: name, contact_email: `${code.toLowerCase()}-e2e@example.test`, code, discount_basis_points: 1000, commission_basis_points: 2000,
    established_in_france: true, legal_name: `${name} EI`, business_id: "73282932000074", billing_address: "1 rue de l'Exemple, Paris" });
  if (saved.outcome !== "saved") throw new Error(saved.reason);
  if ((await partners.verifyBusiness(ACTOR, saved.partner_id, "Annuaire, banc")).outcome !== "verified") throw new Error("verification");
  return saved.partner_id;
};
const sheet = async (id: string) => {
  const read = await partners.sheet(id);
  if (read.outcome !== "found") throw new Error("sheet");
  return read;
};

// --- Confirmation fiscale : franchise en base ---------------------------------
await partners.confirmVat(ACTOR, 0, "2026-12-30", "Banc de bout en bout");
await partners.saveSettings(ACTOR, { default_discount_basis_points: 1000, default_commission_basis_points: 2000, validation_delay_days: 30, payout_threshold_cents: 5000, referral_days: 90 });

// --- Codes chez Stripe ------------------------------------------------------
const iris = await create("Iris Exemple", "IRIS10");
fake.inject("createPromotionCode", new PaymentProviderError("ambiguous", "timeout"), true);
check("E2E INF-T02 : réponse Stripe perdue, rien n'est actif", { status: "pending", reason: "provider_unreachable" }, await manager.activate(ACTOR, iris));
check("E2E INF-T04 : un code non activé est refusé", "unavailable", (await partners.code("IRIS10")).outcome);
check("E2E INF-T02 : la reprise retrouve le code, sans doublon", { status: "active" }, await manager.activate(ACTOR, iris));
const irisCoupon = await psql.query(`select coupon_id from partner_terms where partner_id='${iris}' and state='active';`);
check("E2E INF-T02 : un seul code promotionnel chez Stripe", 1, (await fake.findPromotionCodes(irisCoupon)).length);

// --- Vente par code ---------------------------------------------------------
const first = await tribute();
check("E2E INF-T03 : le lien est retenu pour l'hommage", "kept", (await partners.keepCode(first.owner, first.memorial, "IRIS10", "link")).outcome);
const paid = await buy(first);
const createdParams = JSON.parse(await orderOf(first.memorial, "create_params::text")) as Record<string, unknown>;
check("E2E INF-T02 : la remise part vers Stripe, sans saisie libre de code", [1, false], [(createdParams.discounts as unknown[]).length, "allow_promotion_codes" in createdParams]);
check("E2E INF-T02 : 107,10 € encaissés, Premium accordé", ["10710", "granted", "complet"],
  [await orderOf(first.memorial, "amount_collected::text"), await orderOf(first.memorial, "grant_state"), await psql.query(`select access_level from memorials where id='${first.memorial}';`)]);
let read = await sheet(iris);
check("E2E INF-T07 : commission de 21,42 € en franchise, en attente", [2142, "pending", 10710], [read.sales[0]!.commission_cents, read.sales[0]!.status, read.sales[0]!.eligible_cents]);
await webhook("checkout.session.completed", { id: paid.session, object: "checkout.session" });
await reconcilePartnerSales(partners, Date.now() + 5_000);
read = await sheet(iris);
check("E2E INF-T09 : webhook rejoué et rapprochement, une seule commission", [1, 1], [read.sales.length, read.sales[0]!.entries.length]);

// --- Navigateur falsifié, code retiré entre l'affichage et le clic -----------
const tampered = await tribute();
await partners.keepCode(tampered.owner, tampered.memorial, "IRIS10", "code");
const seen = await shown(tampered);
check("E2E INF-T04 : un total falsifié est refusé", "code_unavailable", (await family.start(tampered.owner, tampered.memorial, { ...seen, partner: { code: "IRIS10", totalMinor: 1 } })).kind);
check("E2E INF-T04 : un code inventé est refusé", "code_unavailable", (await family.start(tampered.owner, tampered.memorial, { ...seen, partner: { code: "FAUX-50", totalMinor: 5950 } })).kind);

// --- Conditions suivantes ----------------------------------------------------
const promotion = await psql.query(`select promotion_code_id from partner_terms where partner_id='${iris}' and state='active';`);
const updated = await partners.save(ACTOR, iris, { display_name: "Iris Exemple", contact_email: "iris10-e2e@example.test", code: "IRIS10", discount_basis_points: 1500, commission_basis_points: 1000,
  established_in_france: true, legal_name: "Iris Exemple EI", business_id: "73282932000074", billing_address: "1 rue de l'Exemple, Paris" });
check("E2E INF-T08 : nouvelles conditions préparées puis activées", ["saved", { status: "active" }], [updated.outcome, await manager.activate(ACTOR, iris)]);
check("E2E INF-T08 : l'ancien code est fermé chez Stripe", false, fake.promotion(promotion)!.active);
check("E2E INF-T08 : la remise montrée avant le changement n'est plus acceptée telle quelle", "code_unavailable", (await family.start(tampered.owner, tampered.memorial, seen)).kind);
check("E2E INF-T08 : la vente passée garde ses conditions", [2142, 2000], [(await sheet(iris)).sales[0]!.commission_cents, (await sheet(iris)).sales[0]!.commission_basis_points]);

// --- Refus de Stripe : la famille n'est jamais bloquée ------------------------
fake.inject("createCheckoutSession", new PaymentProviderError("definitive", "promotion_code_inactive", 400));
check("E2E INF-T04 : remise refusée par Stripe, la famille est invitée à continuer sans code", "code_unavailable", (await checkout(tampered)).kind);
await partners.forgetCode(tampered.owner, tampered.memorial);
await buy(tampered);
check("E2E INF-T01 : sans code, 119 € et aucune commission de plus", ["11900", 1], [await orderOf(tampered.memorial, "amount_collected::text"), (await sheet(iris)).sales.length]);

// --- Validation, versement, remboursement après versement ----------------------
const saleId = (await sheet(iris)).sales[0]!.sale_id;
check("E2E INF-T18 : validation", 1, (await partners.decide(ACTOR, iris, [saleId], "validate", "Banc")).done);
const requestId = randomUUID();
const payout = { requestId, partnerId: iris, saleIds: [saleId], amountCents: 2142, recovered: false, paidOn: new Date().toISOString().slice(0, 10), reference: "VIR-E2E", note: null };
const suspended = await partners.recordPayout(ACTOR, payout);
check("E2E INF-R : versements suspendus avant tout rapprochement", ["refused", false], [suspended.outcome, (await partners.settings()).payouts_open]);
check("E2E INF-R : sans identifiant de reprise, rien ne s'ouvre", "refused", (await createPartnerRepository(client, "test").openPayouts(ACTOR, "Relevé")).outcome);
check("E2E INF-R : rapprochement attesté", ["opened", true], [(await partners.openPayouts(ACTOR, "Relevé bancaire du banc")).outcome, (await partners.settings()).payouts_open]);
const restored = createPartnerRepository(client, "test", partnerRecoveryRef({ HERITAGE_RECOVERY_INCIDENT: randomUUID() }));
check("E2E INF-R : un nouvel incident suspend de nouveau les versements", false, (await restored.settings()).payouts_open);
const small = await partners.recordPayout(ACTOR, payout);
check("E2E INF-A03 : 21,42 €, sous le seuil", ["refused", "below_threshold"], [small.outcome, "reason" in small && small.reason]);
await partners.saveSettings(ACTOR, { default_discount_basis_points: 1000, default_commission_basis_points: 2000, validation_delay_days: 30, payout_threshold_cents: 2000, referral_days: 90 });
const recorded = await partners.recordPayout(ACTOR, payout);
const replay = await partners.recordPayout(ACTOR, payout);
check("E2E INF-T18 : versement enregistré une seule fois", ["recorded", true, 1], [recorded.outcome, replay.outcome === "recorded" && replay.replayed, (await sheet(iris)).payouts.length]);
const refund = fake.addRefund({ paymentIntentId: paid.intent, amount: 10_710, currency: "eur", status: "succeeded", reason: "requested_by_customer", chargeId: null } as never);
await webhook("refund.created", { id: refund, object: "refund", payment_intent: paid.intent });
read = await sheet(iris);
check("E2E INF-T15 : remboursement après versement, 21,42 € à déduire, rien n'est effacé", ["regularisation", -2142, 2, 2142], [read.sales[0]!.status, read.totals.balance_cents, read.sales[0]!.entries.length, read.totals.paid_cents]);

check("E2E INF-A05 : renonciation motivée, historique conservé", ["settled", 0, 3, 2142],
  [(await partners.settleDebt(ACTOR, iris, "waiver", 2142, "Geste exceptionnel")).outcome, (await sheet(iris)).totals.balance_cents, (await sheet(iris)).sales.find(({ sale_id }) => sale_id === saleId)!.entries.length, (await sheet(iris)).totals.waived_cents]);

// --- Suspension ---------------------------------------------------------------
fake.inject("setPromotionCodeActive", new PaymentProviderError("ambiguous", "timeout"));
check("E2E INF-T21 : suspension immédiate, fermeture Stripe à reprendre", { status: "stopped", remaining: 1 }, await manager.stop(ACTOR, iris, "suspended", "essai"));
check("E2E INF-T21 : code refusé par HERITAGE sans attendre Stripe", "unavailable", (await partners.code("IRIS10")).outcome);
check("E2E INF-T21 : la reprise ferme le code", { closed: 1, remaining: 0 }, await manager.closePromotions());
check("E2E INF-T21 : l'hommage acheté avec ce code reste Premium", "complet", await psql.query(`select access_level from memorials where id='${tampered.memorial}';`));

// --- Code déjà pris dans le compte Stripe ----------------------------------------
fake.addForeignPromotion("NOE10");
const noe = await create("Noé Exemple", "NOE10");
check("E2E INF-T04 : un code Stripe étranger n'est jamais adopté", { status: "pending", reason: "code_taken_at_provider" }, await manager.activate(ACTOR, noe));
check("E2E : aucun secret ni adresse dans les journaux", false, logs.some((line) => line.includes(SECRET) || /@example\.test|rk_test_/.test(line)));
out("INFLUENCE-01 E2E PASSED");
