import { randomUUID } from "node:crypto";
import { createPriceManager, type ManagerResult } from "../../../lib/commerce/pricing/price-manager";
import { createSupabasePriceRegistry } from "../../../lib/commerce/pricing/price-registry";
import { SimulatedStripeHttp, type Emission } from "../../../lib/commerce/stripe/simulated-stripe-http.test-support";
import { createStripeProvider } from "../../../lib/commerce/stripe/stripe-provider";
import { createPsql, createPsqlSupabaseClient } from "./psql-client";

/**
 * Chef 10, 10-C.2-R2 — frontières d'autorisation au niveau du TRANSPORT, sur
 * le registre RÉEL (fonctions SQL de la base jetable), le VRAI adaptateur
 * Stripe et le SDK épinglé, client fermé hors portée (`required`, comme le
 * runtime de gestion du tarif). Le serveur Stripe est simulé à la frontière
 * `fetch` : aucun socket. Montants FICTIFS.
 *
 * La perte d'autorisation est injectée PENDANT une requête HTTP déjà émise ;
 * on contrôle ensuite sur la base : état durable, transitions écrites
 * (historique append-only), requêtes réellement émises, version active, et
 * la reprise par un administrateur réautorisé.
 *
 * Lancée par scripts/db/commerce-contract.sh APRÈS C2-R1, sur la même base.
 * Fichier distinct : run-c2.ts et run-c2-r1.ts ne sont pas modifiés.
 * Chaque vérification est imprimée « CHECK<TAB>…<TAB>attendu<TAB>obtenu ».
 */

const psql = createPsql(required("COMMERCE_E2E_PSQL"));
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

const authorization = { allowed: true };
const reauthorize = async () => authorization.allowed;
const sim = new SimulatedStripeHttp(() => authorization.allowed);
const provider = createStripeProvider({ apiKey: "rk_test_SimulatedOnly0000", httpClient: sim.httpClient(), transportAuthorization: "required" });
const client = createPsqlSupabaseClient(psql);
const sql = createSupabasePriceRegistry(client, ENV);
const manager = createPriceManager({ registry: sql, provider, environment: ENV, productId: PRODUCT_ID, pointerLookupKey: POINTER });
const q = (text: string) => psql.query(text);

const versionOfRequest = (requestId: string) => q(`select coalesce((select id::text from commerce_price_versions where request_id='${requestId}' and environment='test'), '00000000-0000-4000-8000-000000000000');`);
const stateOf = (version: string) => q(`select state || ':' || coalesce(failure_code, '-') from commerce_price_versions where id='${version}';`);
const transitions = (version: string) => q(`select count(*) from commerce_price_transitions where version_id='${version}';`);
const lookupKeyOf = (version: string) => q(`select stripe_lookup_key from commerce_price_versions where id='${version}';`);
const closeReplay = (version: string) => q(`set session_replication_role = replica; update commerce_price_versions set provider_replay_deadline = now() - interval '1 second' where id='${version}';`);
const activeAmount = async () => {
  const a = await sql.readActive();
  return a === null ? "none" : `${a.amountCents}`;
};
const outcome = (r: ManagerResult) => (r.status === "ok" ? `ok:${r.change.state}` : `${r.status}:${"reason" in r ? r.reason : ""}`);
const isCreate = (e: Emission) => e.method === "POST" && e.path === "/v1/prices";
const emittedSince = (from: number, keep: (e: Emission) => boolean = () => true) => sim.emissions.slice(from).filter(keep);
const lookups = (from: number, key: string) => emittedSince(from, (e) => e.method === "GET" && e.path === "/v1/prices" && e.lookupKey === key).map((e) => `active=${e.active}`).join(",");

/** Une création dont la réponse est incertaine (500, aucun renvoi), puis fenêtre de rejeu close : la reprise passe par la recherche en deux lectures. */
async function uncertain(amountCents: number): Promise<string> {
  authorization.allowed = true;
  sim.inject(isCreate, { kind: "server_error" });
  const request = randomUUID();
  await manager.prepare(ADMIN, { requestId: request, source: "create", amountCents }, reauthorize);
  const version = await versionOfRequest(request);
  await closeReplay(version);
  return version;
}

async function main(): Promise<void> {
  console.log = (...args: unknown[]) => logs.push(args.map(String).join(" "));
  console.info = console.log;
  console.warn = console.log;
  console.error = console.log;

  const base = await sql.readActive();
  if (base === null || base.stripePriceRef === null) throw new Error("c2-r2 expects an active version left by c2-r1");
  sim.addPrice({ id: base.stripePriceRef, product: PRODUCT_ID, unit_amount: base.amountCents, lookup_key: POINTER });
  const baseAmount = `${base.amountCents}`;

  // ------------------------------------------------ 1. test Codex : révocation pendant la première lecture de recherche
  const v1 = await uncertain(16_900);
  const key1 = await lookupKeyOf(v1);
  const t1 = await transitions(v1);
  let from = sim.emissions.length;
  sim.during = (e) => {
    if (e.method === "GET" && e.active === "true") authorization.allowed = false;
  };
  const s1 = await manager.synchronize(ADMIN, v1, reauthorize);
  sim.during = null;
  check("C2-R2 E2E: revoked during the first lookup read: the second read is never emitted, nothing is written, no absence is concluded, the active price is kept",
    `pending:reauthorization_required|active=true|provider_unknown|${t1}|${baseAmount}`,
    `${outcome(s1)}|${lookups(from, key1)}|${(await stateOf(v1)).split(":")[0]}|${await transitions(v1)}|${await activeAmount()}`);
  authorization.allowed = true;
  from = sim.emissions.length;
  const s1b = await manager.synchronize(ADMIN, v1, reauthorize);
  check("C2-R2 E2E: after re-authentication, absence is concluded only after BOTH complete reads; no price is created",
    `ok:failed|failed:provider_absent|active=true,active=false|0|${baseAmount}`,
    `${outcome(s1b)}|${await stateOf(v1)}|${lookups(from, key1)}|${emittedSince(from, isCreate).length}|${await activeAmount()}`);

  // ------------------------------------------------ 2. recherche incomplète (page tronquée) : jamais une preuve d'absence
  const v2 = await uncertain(17_900);
  const key2 = await lookupKeyOf(v2);
  const t2 = await transitions(v2);
  sim.inject((e) => e.method === "GET" && e.lookupKey === key2 && e.active === "false", { kind: "has_more" });
  const s2 = await manager.synchronize(ADMIN, v2, reauthorize);
  check("C2-R2 E2E: a truncated lookup (has_more) is not proof of absence: pending, no failure recorded, version recoverable",
    `pending:provider_unreachable|provider_unknown|${t2}`, `${outcome(s2)}|${(await stateOf(v2)).split(":")[0]}|${await transitions(v2)}`);
  const s2b = await manager.synchronize(ADMIN, v2, reauthorize);
  check("C2-R2 E2E: the complete lookup then concludes", "ok:failed|failed:provider_absent", `${outcome(s2b)}|${await stateOf(v2)}`);

  // ------------------------------------------------ 3. renvoi automatique du SDK (connexion fermée après traitement) révoqué
  sim.inject(isCreate, { kind: "processed_then_reset" });
  sim.during = (e) => {
    if (isCreate(e)) authorization.allowed = false;
  };
  from = sim.emissions.length;
  const r3 = randomUUID();
  const p3 = await manager.prepare(ADMIN, { requestId: r3, source: "create", amountCents: 18_900 }, reauthorize);
  sim.during = null;
  const v3 = await versionOfRequest(r3);
  check("C2-R2 E2E: authorization lost while a creation was processed and the connection reset: the SDK re-send is NOT emitted; the attempt stays durable (provider_pending)",
    "pending:reauthorization_required|1|provider_pending", `${outcome(p3)}|${emittedSince(from, isCreate).length}|${(await stateOf(v3)).split(":")[0]}`);
  authorization.allowed = true;
  const s3 = await manager.synchronize(ADMIN, v3, reauthorize);
  const posts3 = emittedSince(from, isCreate);
  const version3 = await q(`select version_key from commerce_price_versions where id='${v3}';`);
  check("C2-R2 E2E: after re-authentication the replay carries the SAME idempotency key: one price for the version, verified",
    "ok:verified|2|1|1", `${outcome(s3)}|${posts3.length}|${new Set(posts3.map((e) => e.idempotencyKey)).size}|${sim.pricesForVersion(version3).length}`);
  await manager.abandon(ADMIN, v3, "recette", reauthorize);

  // ------------------------------------------------ 4. client fermé hors portée
  from = sim.emissions.length;
  const i4 = await manager.inspect();
  check("C2-R2 E2E: the pricing client emits nothing outside an authorized scope (fail closed)", "unavailable|0", `${i4.status}|${emittedSince(from).length}`);

  // ------------------------------------------------ 5. historique et confidentialité
  check("C2-R2 E2E: decision history stays append-only (no transition orphaned)",
    "0", await q("select count(*) from commerce_price_transitions t where not exists (select 1 from commerce_price_versions v where v.id = t.version_id);"));
  const leaked = logs.filter((line) => /rk_test_|whsec_|sk_/.test(line)).length;
  check("C2-R2 E2E: nothing sensitive in the logs", "0", `${leaked}`);
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    process.stderr.write(`c2-r2 e2e runner failed: ${error instanceof Error ? error.message : "unknown"}\n`);
    process.exit(1);
  },
);
