import { randomUUID } from "node:crypto";
import { createFamilyCommerce } from "../../../lib/commerce/family/family-commerce";
import { createPriceManager, type ManagerResult } from "../../../lib/commerce/pricing/price-manager";
import { createSupabasePriceRegistry, type PriceRegistry } from "../../../lib/commerce/pricing/price-registry";
import { createCheckoutService } from "../../../lib/commerce/stripe/checkout-service";
import { createSupabaseCommerceRepository } from "../../../lib/commerce/stripe/commerce-repository";
import type { CommerceCheckoutConfig } from "../../../lib/commerce/stripe/config";
import { FakeStripe } from "../../../lib/commerce/stripe/fake-provider";
import { createPaymentSync } from "../../../lib/commerce/stripe/payment-sync";
import { PaymentProviderError } from "../../../lib/commerce/stripe/provider";
import { createPsql, createPsqlSupabaseClient } from "./psql-client";

/**
 * Chef 10, 10-C.2-R1 — frontières d'autorisation du moteur tarifaire, sur le
 * registre RÉEL (fonctions SQL de la base jetable) et l'adaptateur Stripe
 * SIMULÉ. Montants FICTIFS.
 *
 * La perte d'autorisation est injectée de façon déterministe ENTRE deux
 * effets (après une écriture SQL, ou pendant un appel Stripe déjà envoyé),
 * puis on contrôle sur la base : l'état durable, le nombre de transitions
 * écrites (historique append-only), les appels Stripe réellement faits, ce
 * que la famille peut acheter, et la reprise par un administrateur
 * réautorisé.
 *
 * Lancée par scripts/db/commerce-contract.sh APRÈS la recette C2-E2E, sur la
 * même base (version active 129 fictifs, pointeur `sim_heritage_lookup`
 * réaligné). Fichier distinct : run-c2.ts n'est pas modifié (lot R10 du
 * Chef 12). Chaque vérification est imprimée « CHECK<TAB>…<TAB>attendu<TAB>obtenu ».
 */

const psql = createPsql(required("COMMERCE_E2E_PSQL"));
const memorials = required("COMMERCE_C2R1_MEMORIALS").split(/\s+/).filter(Boolean);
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
const fake = new FakeStripe({ nowSeconds: nowSec(), idNamespace: "R1" });
const tick = () => fake.setNow(nowSec());
const client = createPsqlSupabaseClient(psql);
const repository = createSupabaseCommerceRepository(client, ENV);
const sql = createSupabasePriceRegistry(client, ENV);
const q = (text: string) => psql.query(text);

/**
 * Point d'arrêt déterministe : une action exécutée juste APRÈS l'appel nommé
 * (écriture SQL ou appel Stripe, réussi ou en échec) et avant l'effet
 * suivant — c'est-à-dire « l'effet est parti, sa réponse est en route ».
 */
const afterCall = new Map<string, () => void>();
function breakpoints<T extends object>(target: T): T {
  return new Proxy(target, {
    get(object, key, receiver) {
      const value = Reflect.get(object, key, receiver) as unknown;
      if (typeof value !== "function") return value;
      return async (...args: unknown[]) => {
        try {
          return await (value as (...a: unknown[]) => Promise<unknown>).apply(object, args);
        } finally {
          const hook = afterCall.get(String(key));
          if (hook) {
            afterCall.delete(String(key));
            hook();
          }
        }
      };
    },
  });
}
const registry: PriceRegistry = breakpoints(sql);
const provider = breakpoints(fake);

const sync = createPaymentSync({ provider: fake, repository, environment: ENV, now: Date.now });
const config: CommerceCheckoutConfig = {
  environment: ENV, restrictedKey: "rk_test_SimulatedOnly0000", productId: PRODUCT_ID, pointerLookupKey: POINTER, siteOrigin: "https://heritage.test",
};
const checkout = createCheckoutService({ config, provider: fake, repository, sync });
const family = createFamilyCommerce({ environment: ENV, checkout, repository, sync, trafficAllowed: () => true });
const manager = createPriceManager({ registry, provider, environment: ENV, productId: PRODUCT_ID, pointerLookupKey: POINTER });

/** L'autorisation de l'administrateur, relue à chaque frontière : révocable à tout instant. */
const authorization = { allowed: true, checks: 0 };
const reauthorize = async () => {
  authorization.checks += 1;
  return authorization.allowed;
};
const revoke = () => {
  authorization.allowed = false;
};
const restore = () => {
  authorization.allowed = true;
};

let memorialIndex = 0;
function nextMemorial(): string {
  const id = memorials[memorialIndex];
  memorialIndex += 1;
  if (!id) throw new Error("not enough c2-r1 memorials");
  return id;
}
const ownerOf = (memorial: string) => q(`select owner_id from memorials where id='${memorial}';`);
const orderCount = (memorial: string) => q(`select count(*) from commerce_orders where memorial_id='${memorial}';`);
const stateOf = (version: string) => q(`select state from commerce_price_versions where id='${version}';`);
/** Le changement d'une demande, lu en base (indépendant du résultat rendu). */
const versionOfRequest = (requestId: string) => q(`select coalesce((select id::text from commerce_price_versions where request_id='${requestId}' and environment='test'), '00000000-0000-4000-8000-000000000000');`);
const transitions = (version: string) => q(`select count(*) from commerce_price_transitions where version_id='${version}';`);
const activeAmount = async () => {
  const a = await sql.readActive();
  return a === null ? "none" : `${a.amountCents}`;
};
const outcome = (r: ManagerResult) => (r.status === "ok" ? `ok:${r.change.state}` : `${r.status}:${"reason" in r ? r.reason : ""}`);
const calls = () => ({ ...fake.calls });
const delta = (before: Record<string, number>, method: string) => (fake.calls[method] ?? 0) - (before[method] ?? 0);
async function purchase(memorial: string): Promise<string> {
  const owner = await ownerOf(memorial);
  const quoted = (await family.quote(owner, memorial))?.applicable ?? null;
  tick();
  return (await family.start(owner, memorial, quoted)).kind;
}

async function main(): Promise<void> {
  console.log = (...args: unknown[]) => logs.push(args.map(String).join(" "));
  console.info = console.log;
  console.warn = console.log;
  console.error = console.log;

  // L'état laissé par C2-E2E, reproduit chez le « Stripe » de cette recette.
  const base = await sql.readActive();
  if (base === null || base.stripePriceRef === null) throw new Error("c2-r1 expects an active version left by c2-e2e");
  fake.addPrice({ id: base.stripePriceRef, productId: PRODUCT_ID, unitAmount: base.amountCents }, POINTER);
  const baseAmount = `${base.amountCents}`;
  const baseRef = base.stripePriceRef;

  // ------------------------------------------------ 1. après la préparation SQL, avant l'appel Stripe
  let c0 = calls();
  afterCall.set("prepare", revoke);
  const r1 = randomUUID();
  const p1 = await manager.prepare(ADMIN, { requestId: r1, source: "create", amountCents: 13_900 }, reauthorize);
  const v1 = await versionOfRequest(r1);
  check("C2-R1 E2E: revoked after the SQL preparation: no Stripe call, nothing further written, pending (reauthorization required)",
    "pending:reauthorization_required|prepared|1|0|0", `${outcome(p1)}|${await stateOf(v1)}|${await transitions(v1)}|${delta(c0, "createPrice")}|${fake.totalCalls() - Object.values(c0).reduce((a, b) => a + b, 0)}`);
  restore();
  c0 = calls();
  const s1 = await manager.synchronize(ADMIN, v1, reauthorize);
  check("C2-R1 E2E: an authorized resume creates the price once and verifies it", "ok:verified|1", `${outcome(s1)}|${delta(c0, "createPrice")}`);

  // ------------------------------------------------ 2. second facteur expiré pendant une observation Stripe
  const t2 = await transitions(v1);
  c0 = calls();
  afterCall.set("retrievePrice", revoke);
  const o2 = await manager.synchronize(ADMIN, v1, reauthorize);
  check("C2-R1 E2E: authorization lost during a Stripe observation: the observation is not recorded, plain denial, state unchanged",
    `denied:|verified|${t2}|1`, `${outcome(o2)}|${await stateOf(v1)}|${await transitions(v1)}|${delta(c0, "retrievePrice")}`);
  restore();

  // ------------------------------------------------ 3. capacité perdue avant l'activation
  const read1 = await sql.readChange(v1);
  const confirmation = read1?.change.confirmation ?? "";
  const t3 = await transitions(v1);
  c0 = calls();
  afterCall.set("retrievePrice", revoke); // dernière relecture Stripe faite, l'écriture d'activation ne l'est pas
  const a3 = await manager.activate(ADMIN, v1, confirmation, reauthorize);
  check("C2-R1 E2E: capability lost before activation: no activation written, pointer untouched, the old price is still sold",
    `denied:|verified|${t3}|0|${baseRef}|${baseAmount}`,
    `${outcome(a3)}|${await stateOf(v1)}|${await transitions(v1)}|${delta(c0, "designatePrice")}|${fake.designated(POINTER)}|${await activeAmount()}`);
  restore();

  // ------------------------------------------------ 4. capacité perdue après le transfert du pointeur
  const v1Ref = (await sql.readChange(v1))?.change.stripePriceRef ?? "";
  c0 = calls();
  afterCall.set("designatePrice", revoke);
  const a4 = await manager.activate(ADMIN, v1, confirmation, reauthorize);
  const m4 = nextMemorial();
  check("C2-R1 E2E: revoked after the pointer transfer: activation NOT declared (activating), the family cannot buy (fail closed), no order",
    `pending:reauthorization_required|activating|1|${v1Ref}|${baseAmount}|unavailable|0`,
    `${outcome(a4)}|${await stateOf(v1)}|${delta(c0, "designatePrice")}|${fake.designated(POINTER)}|${await activeAmount()}|${await purchase(m4)}|${await orderCount(m4)}`);
  restore();

  // ------------------------------------------------ 5. révocation pendant une reprise
  c0 = calls();
  afterCall.set("retrievePrice", revoke); // relecture du pointeur faite, l'inscription de l'activation ne l'est pas
  const t5 = await transitions(v1);
  const r5 = await manager.resumeActivation(ADMIN, v1, reauthorize);
  check("C2-R1 E2E: revoked during a resume (idempotent re-designation and pointer read done, completion not written): still activating, nothing written",
    `activating|${t5}|1|${v1Ref}`, `${await stateOf(v1)}|${await transitions(v1)}|${delta(c0, "designatePrice")}|${fake.designated(POINTER)}`);
  consoleLog(`INFO\treprise révoquée : ${outcome(r5)}`);
  restore();

  // ------------------------------------------------ 6. révocation pendant un retour arrière
  c0 = calls();
  afterCall.set("designatePrice", revoke);
  const x6 = await manager.cancelActivation(ADMIN, v1, reauthorize);
  // Pointeur revenu sur l'ancien prix, qui est aussi la version active du
  // registre : vendre l'ancien tarif est cohérent ; seule l'activation du
  // nouveau n'est jamais déclarée.
  check("C2-R1 E2E: revoked during a cancel (pointer moved back, cancellation not written): pending, still activating, only the price in force (old) is sold",
    `pending:reauthorization_required|activating|${baseRef}|redirect`,
    `${outcome(x6)}|${await stateOf(v1)}|${fake.designated(POINTER)}|${await purchase(m4)}`);
  restore();
  const x6b = await manager.cancelActivation(ADMIN, v1, reauthorize);
  check("C2-R1 E2E: an authorized cancel then completes: the old price is active and sold again, the new version is no longer activating",
    `${baseAmount}|${baseRef}|redirect`, `${await activeAmount()}|${fake.designated(POINTER)}|${await purchase(m4)}`);
  consoleLog(`INFO\tannulation autorisée : ${outcome(x6b)} (${await stateOf(v1)})`);
  // Revenue à « verified », la version 139 reste le changement en vol : l'abandonner (un seul changement à la fois).
  await manager.abandon(ADMIN, v1, "recette", reauthorize);

  // ------------------------------------------------ 7. réponse Stripe incertaine puis réauthentification
  c0 = calls();
  fake.inject("createPrice", new PaymentProviderError("ambiguous", "network_timeout"), true);
  afterCall.set("createPrice", revoke);
  const r7 = randomUUID();
  const p7 = await manager.prepare(ADMIN, { requestId: r7, source: "create", amountCents: 14_900 }, reauthorize);
  const v7 = await versionOfRequest(r7);
  const key7 = (await sql.readChange(v7))?.change.stripeLookupKey ?? "";
  const created7 = fake.designated(key7);
  check("C2-R1 E2E: uncertain Stripe response with authorization lost: the attempt stays durable (provider_pending), the failure is not recorded",
    "pending:reauthorization_required|provider_pending|1|true", `${outcome(p7)}|${await stateOf(v7)}|${delta(c0, "createPrice")}|${created7 !== null}`);
  restore();
  const s7 = await manager.synchronize(ADMIN, v7, reauthorize);
  const ref7 = (await sql.readChange(v7))?.change.stripePriceRef ?? "";
  check("C2-R1 E2E: after re-authentication the replay (same idempotency key) recovers the SAME price: one price created, verified",
    `ok:verified|2|true`, `${outcome(s7)}|${delta(c0, "createPrice")}|${ref7 === created7 && created7 !== null}`);

  // ------------------------------------------------ 8. activation complète puis refus d'abandon révoqué
  const read7 = await sql.readChange(v7);
  const a8 = await manager.activate(ADMIN, v7, read7?.change.confirmation ?? "", reauthorize);
  check("C2-R1 E2E: with an authorization that stays valid, activation completes (single active version, pointer coherent)",
    `ok:active|14900|1|${ref7}`,
    `${outcome(a8)}|${await activeAmount()}|${await q("select count(*) from commerce_price_versions where environment='test' and state='active';")}|${fake.designated(POINTER)}`);

  const r9 = randomUUID();
  await manager.prepare(ADMIN, { requestId: r9, source: "create", amountCents: 15_900 }, reauthorize);
  const v9 = await versionOfRequest(r9);
  const t9 = await transitions(v9);
  revoke();
  const b9 = await manager.abandon(ADMIN, v9, "recette", reauthorize);
  check("C2-R1 E2E: a revoked abandon is a plain refusal: nothing written", `denied:|verified|${t9}`, `${outcome(b9)}|${await stateOf(v9)}|${await transitions(v9)}`);
  restore();
  await manager.abandon(ADMIN, v9, "recette", reauthorize);

  // ------------------------------------------------ 9. droits et confidentialité
  check("C2-R1 E2E: decision history stays append-only (no transition deleted or rewritten)",
    "0", await q("select count(*) from commerce_price_transitions t where not exists (select 1 from commerce_price_versions v where v.id = t.version_id);"));
  const leaked = logs.filter((line) => /rk_test_|whsec_|sk_/.test(line)).length;
  check("C2-R1 E2E: nothing sensitive in the logs", "0", `${leaked}`);
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    process.stderr.write(`c2-r1 e2e runner failed: ${error instanceof Error ? error.message : "unknown"}\n`);
    process.exit(1);
  },
);
