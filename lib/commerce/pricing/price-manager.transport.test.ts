import { describe, expect, it } from "vitest";
import { createStripeProvider } from "@/lib/commerce/stripe/stripe-provider";
import { SimulatedStripeHttp, type Emission } from "@/lib/commerce/stripe/simulated-stripe-http.test-support";
import { createPriceManager, type ManagerResult, type PriceManager } from "./price-manager";
import { MemoryRegistry } from "./memory-price-registry.test-support";
import type { PriceVersion } from "./price-registry";

/**
 * Chef 10, 10-C.2-R2 — frontières d'autorisation au niveau du TRANSPORT.
 *
 * Même méthode que 10-C.2-R1, à la granularité réelle des effets externes :
 * un effet est une écriture du registre OU une requête HTTP réellement émise
 * par le VRAI adaptateur et le VRAI SDK Stripe épinglé (transport `fetch`
 * simulé, aucun socket). Une méthode fournisseur qui émet deux requêtes
 * (recherche actifs + archivés) ou un renvoi automatique du SDK (connexion
 * fermée) compte pour autant d'effets.
 *
 * Pour chaque parcours : trace de référence T sans révocation ; puis pour
 * chaque k, révocation dès que k effets ont été envoyés. Attendu : exactement
 * T[0..k), aucun effet après le refus, résultat honnête, et une reprise
 * autorisée qui rejoint l'état final sans second prix chez Stripe.
 */

const ADMIN = "00000000-0000-4000-8000-0000000000aa";
const PRODUCT = "prod_SimR2";
const POINTER = "sim_r2_pointer";
const OLD_PRICE = "price_SimR2Old";
const REQ = "22222222-2222-4222-8222-222222222222";

type Entry = { kind: "auth"; granted: boolean } | { kind: "effect"; name: string; mutates: boolean };

const REGISTRY_WRITES = [
  "prepare", "beginProviderRequest", "recordProviderFailure", "recordObservation",
  "beginActivation", "completeActivation", "cancelActivation", "abandon",
] as const;

interface Bench {
  journal: Entry[];
  registry: MemoryRegistry;
  http: SimulatedStripeHttp;
  manager: PriceManager;
  revokeAfter: number;
  reauthorize: () => Promise<boolean>;
  allow: () => Promise<boolean>;
  oldVersion: PriceVersion | null;
}

const effects = (journal: Entry[]) => journal.filter((e): e is Extract<Entry, { kind: "effect" }> => e.kind === "effect");
const names = (journal: Entry[]) => effects(journal).map((e) => e.name);
const httpName = (e: Emission) => `http.${e.method} ${e.path.replace(/price_[A-Za-z0-9]+/, ":id")}${e.active === null ? "" : ` active=${e.active}`}`;

function bench(options: { empty?: boolean } = {}): Bench {
  let clock = 0;
  const now = () => new Date(Date.UTC(2026, 11, 9, 10, 0, clock++)).toISOString();
  const journal: Entry[] = [];
  const registry = new MemoryRegistry(now, ADMIN, PRODUCT);
  const b = {} as Bench;
  const http = new SimulatedStripeHttp(() => effects(journal).length < b.revokeAfter);
  // L'émission est journalisée À SON DÉPART, comme effet.
  const original = http.emissions.push.bind(http.emissions);
  http.emissions.push = (...items: Emission[]) => {
    for (const e of items) journal.push({ kind: "effect", name: httpName(e), mutates: e.method !== "GET" });
    return original(...items);
  };
  http.addPrice({ id: OLD_PRICE, product: PRODUCT, unit_amount: 11_900, lookup_key: POINTER });
  const oldVersion = options.empty ? null : registry.seedActive(11_900, OLD_PRICE);
  const journaledRegistry = new Proxy(registry, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      if ((REGISTRY_WRITES as readonly string[]).includes(String(prop))) {
        return (...args: unknown[]) => {
          journal.push({ kind: "effect", name: `registry.${String(prop)}`, mutates: true });
          return value.apply(target, args);
        };
      }
      return value.bind(target);
    },
  });
  // Le VRAI adaptateur, en mode fermé hors portée (comme le runtime de gestion du tarif).
  const provider = createStripeProvider({ apiKey: "rk_test_SimulatedR2Only0000", httpClient: http.httpClient(), transportAuthorization: "required" });
  Object.assign(b, {
    journal, registry, http, oldVersion, revokeAfter: Infinity,
    manager: createPriceManager({ registry: journaledRegistry, provider, environment: "test", productId: PRODUCT, pointerLookupKey: POINTER }),
    reauthorize: async () => {
      const granted = effects(journal).length < b.revokeAfter;
      journal.push({ kind: "auth", granted });
      return granted;
    },
    allow: async () => true,
  });
  return b;
}

function durable(b: Bench) {
  return {
    versions: [...b.registry.versions.values()].map((v) => `${v.amountCents}:${v.state}`).join(","),
    pointer: b.http.designated(POINTER),
    // Prix réellement créés chez « Stripe » pour chaque version (réponse reçue ou perdue).
    pricesPerVersion: [...b.registry.versions.values()].map((v) => b.http.pricesForVersion(v.versionKey).length).join(","),
  };
}

interface Scenario {
  name: string;
  empty?: boolean;
  arrange?: (b: Bench) => Promise<string | void>;
  act: (b: Bench, target: string | void) => Promise<ManagerResult>;
  recover: (b: Bench, target: string | void) => Promise<unknown>;
}

const v129 = (b: Bench) => [...b.registry.versions.values()].find((v) => v.amountCents === 12_900)?.versionId;
const isCreate = (e: Emission) => e.method === "POST" && e.path === "/v1/prices";
const isDesignate = (e: Emission) => e.method === "POST" && e.path.startsWith("/v1/prices/");

async function verified129(b: Bench): Promise<string> {
  const r = await b.manager.prepare(ADMIN, { requestId: REQ, source: "create", amountCents: 12_900 }, b.allow);
  if (r.status !== "ok" || r.change.state !== "verified") throw new Error(`arrange: ${JSON.stringify(r)}`);
  return r.change.versionId;
}
async function activating129(b: Bench): Promise<string> {
  const id = await verified129(b);
  await b.registry.beginActivation(id, ADMIN, b.registry.confirmationOf(id));
  return id;
}
/** Création dont la réponse a été perdue (le prix existe chez Stripe), état provider_unknown. */
async function uncertain129(b: Bench, processed: boolean): Promise<string> {
  b.http.inject(isCreate, processed ? { kind: "processed_then_lost" } : { kind: "server_error" });
  await b.manager.prepare(ADMIN, { requestId: REQ, source: "create", amountCents: 12_900 }, b.allow);
  const id = v129(b)!;
  if (b.registry.versions.get(id)!.state !== "provider_unknown") throw new Error("arrange: expected provider_unknown");
  return id;
}
async function resumeOrActivate(b: Bench, id: string): Promise<void> {
  const v = b.registry.versions.get(id)!;
  if (v.state === "activating") await b.manager.resumeActivation(ADMIN, id, b.allow);
  else if (v.state === "verified") await b.manager.activate(ADMIN, id, b.registry.confirmationOf(id), b.allow);
  else await b.manager.synchronize(ADMIN, id, b.allow);
}

const SCENARIOS: Scenario[] = [
  {
    name: "préparation : création chez Stripe (POST /v1/prices)",
    act: (b) => b.manager.prepare(ADMIN, { requestId: REQ, source: "create", amountCents: 12_900 }, b.reauthorize),
    recover: async (b) => {
      const id = v129(b);
      if (id === undefined) await b.manager.prepare(ADMIN, { requestId: REQ, source: "create", amountCents: 12_900 }, b.allow);
      else await b.manager.synchronize(ADMIN, id, b.allow);
    },
  },
  {
    name: "création : connexion fermée après traitement, renvoi automatique du SDK (deux POST, même clé)",
    arrange: async (b) => {
      b.http.inject(isCreate, { kind: "processed_then_reset" });
    },
    act: (b) => b.manager.prepare(ADMIN, { requestId: REQ, source: "create", amountCents: 12_900 }, b.reauthorize),
    recover: async (b) => {
      const id = v129(b);
      if (id === undefined) await b.manager.prepare(ADMIN, { requestId: REQ, source: "create", amountCents: 12_900 }, b.allow);
      else await b.manager.synchronize(ADMIN, id, b.allow);
    },
  },
  {
    name: "retour à une version passée (reuse : GET /v1/prices/:id)",
    arrange: async (b) => {
      const id = await activating129(b);
      await b.manager.resumeActivation(ADMIN, id, b.allow);
    },
    act: (b) => b.manager.prepare(ADMIN, { requestId: "33333333-3333-4333-8333-333333333333", source: "reuse", amountCents: 11_900, reuseVersionId: b.oldVersion!.versionId }, b.reauthorize),
    recover: async (b) => {
      const id = [...b.registry.versions.values()].find((v) => v.source === "reuse")?.versionId;
      if (id === undefined) await b.manager.prepare(ADMIN, { requestId: "33333333-3333-4333-8333-333333333333", source: "reuse", amountCents: 11_900, reuseVersionId: b.oldVersion!.versionId }, b.allow);
      else await b.manager.synchronize(ADMIN, id, b.allow);
    },
  },
  {
    name: "amorçage : lecture du pointeur puis du prix",
    empty: true,
    act: (b) => b.manager.prepare(ADMIN, { requestId: REQ, source: "adopt" }, b.reauthorize),
    recover: async (b) => {
      const id = [...b.registry.versions.values()][0]?.versionId;
      if (id === undefined) await b.manager.prepare(ADMIN, { requestId: REQ, source: "adopt" }, b.allow);
      else await b.manager.synchronize(ADMIN, id, b.allow);
    },
  },
  {
    name: "rejeu dans la fenêtre (même clé d'idempotence)",
    arrange: (b) => uncertain129(b, true),
    act: (b, id) => b.manager.synchronize(ADMIN, id!, b.reauthorize),
    recover: (b, id) => b.manager.synchronize(ADMIN, id!, b.allow),
  },
  {
    name: "fenêtre close, prix trouvé (deux lectures HTTP : actifs puis archivés)",
    arrange: async (b) => {
      const id = await uncertain129(b, true);
      b.registry.replayClosed = true;
      return id;
    },
    act: (b, id) => b.manager.synchronize(ADMIN, id!, b.reauthorize),
    recover: (b, id) => b.manager.synchronize(ADMIN, id!, b.allow),
  },
  {
    name: "fenêtre close, prix absent (conclusion d'absence après DEUX lectures complètes seulement)",
    arrange: async (b) => {
      const id = await uncertain129(b, false);
      b.registry.replayClosed = true;
      return id;
    },
    act: (b, id) => b.manager.synchronize(ADMIN, id!, b.reauthorize),
    recover: (b, id) => b.manager.synchronize(ADMIN, id!, b.allow),
  },
  {
    name: "fenêtre close, prix archivé (trouvé à la seconde lecture)",
    arrange: async (b) => {
      const id = await uncertain129(b, true);
      b.http.prices.get(b.http.pricesForVersion(b.registry.versions.get(id)!.versionKey)[0].id)!.active = false;
      b.registry.replayClosed = true;
      return id;
    },
    act: (b, id) => b.manager.synchronize(ADMIN, id!, b.reauthorize),
    recover: (b, id) => b.manager.synchronize(ADMIN, id!, b.allow),
  },
  {
    name: "création refusée définitivement (400)",
    arrange: async (b) => {
      b.http.inject(isCreate, { kind: "bad_request" });
    },
    act: (b) => b.manager.prepare(ADMIN, { requestId: REQ, source: "create", amountCents: 12_900 }, b.reauthorize),
    recover: async (b) => {
      const id = v129(b);
      if (id === undefined) {
        b.http.inject(isCreate, { kind: "bad_request" });
        await b.manager.prepare(ADMIN, { requestId: REQ, source: "create", amountCents: 12_900 }, b.allow);
      } else if (b.registry.versions.get(id)!.state !== "failed") {
        b.http.inject(isCreate, { kind: "bad_request" });
        await b.manager.synchronize(ADMIN, id, b.allow);
      }
    },
  },
  {
    name: "observation d'un prix disparu (404)",
    arrange: async (b) => {
      const id = await verified129(b);
      b.http.remove(b.registry.versions.get(id)!.stripePriceRef!);
      return id;
    },
    act: (b, id) => b.manager.synchronize(ADMIN, id!, b.reauthorize),
    recover: async (b, id) => {
      if (b.registry.versions.get(id!)!.state !== "failed") await b.manager.synchronize(ADMIN, id!, b.allow);
    },
  },
  {
    name: "confirmation et activation (relecture, transfert, relecture du pointeur)",
    arrange: (b) => verified129(b),
    act: (b, id) => b.manager.activate(ADMIN, id!, b.registry.confirmationOf(id!), b.reauthorize),
    recover: (b, id) => resumeOrActivate(b, id!),
  },
  {
    name: "reprise d'une activation interrompue",
    arrange: (b) => activating129(b),
    act: (b, id) => b.manager.resumeActivation(ADMIN, id!, b.reauthorize),
    recover: (b, id) => b.manager.resumeActivation(ADMIN, id!, b.allow),
  },
  {
    name: "reprise dont le transfert est refusé (400), relecture puis annulation",
    arrange: async (b) => {
      const id = await activating129(b);
      b.http.inject(isDesignate, { kind: "bad_request" });
      return id;
    },
    act: (b, id) => b.manager.resumeActivation(ADMIN, id!, b.reauthorize),
    recover: async (b, id) => {
      if (b.registry.versions.get(id!)!.state === "activating") {
        b.http.inject(isDesignate, { kind: "bad_request" });
        await b.manager.resumeActivation(ADMIN, id!, b.allow);
      }
    },
  },
  {
    name: "annulation d'une activation (pointeur déjà transféré)",
    arrange: async (b) => {
      const id = await activating129(b);
      const ref = b.registry.versions.get(id)!.stripePriceRef!;
      b.http.prices.get(OLD_PRICE)!.lookup_key = null;
      b.http.prices.get(ref)!.lookup_key = POINTER;
      return id;
    },
    act: (b, id) => b.manager.cancelActivation(ADMIN, id!, b.reauthorize),
    recover: (b, id) => b.manager.cancelActivation(ADMIN, id!, b.allow),
  },
];

async function play(scenario: Scenario, revokeAfter: number) {
  const b = bench({ empty: scenario.empty });
  const target = await scenario.arrange?.(b);
  b.journal.length = 0;
  b.revokeAfter = revokeAfter;
  const result = await scenario.act(b, target);
  return { b, target, result, journal: [...b.journal] };
}

describe.runIf(Boolean(process.env.R2_EVIDENCE_FILE))("10-C.2-R2 — relevé de preuves (transport)", () => {
  it("relevé exhaustif des frontières HTTP et SQL", async () => {
    const { appendFileSync, writeFileSync } = await import("node:fs");
    const file = process.env.R2_EVIDENCE_FILE!;
    writeFileSync(file, "");
    for (const scenario of SCENARIOS) {
      const trace = names((await play(scenario, Infinity)).journal);
      for (let k = 0; k < trace.length; k += 1) {
        const run = await play(scenario, k);
        const executed = names(run.journal);
        const result = "reason" in run.result ? `${run.result.status}:${run.result.reason}` : run.result.status === "ok" ? `ok:${run.result.outcome}` : run.result.status;
        appendFileSync(file, JSON.stringify({
          scenario: scenario.name, boundary: `révocation avant « ${trace[k]} » (après ${k} effet(s))`,
          unauthorizedEffects: executed.slice(k), result, durable: durable(run.b),
        }) + "\n");
      }
    }
  }, 120_000);
});

describe("10-C.2-R2 — chaque requête HTTP réellement émise est immédiatement précédée de son propre contrôle accordé", () => {
  for (const scenario of SCENARIOS) {
    it(scenario.name, async () => {
      const { journal } = await play(scenario, Infinity);
      expect(names(journal).some((n) => n.startsWith("http.")), "le parcours émet au moins une requête").toBe(true);
      const unguarded = journal.flatMap((entry, i) =>
        entry.kind === "effect" && !(journal[i - 1]?.kind === "auth" && (journal[i - 1] as { granted: boolean }).granted) ? [`${i}:${entry.name}`] : []);
      expect(unguarded, "effets sans contrôle propre immédiatement avant").toEqual([]);
    });
  }
});

describe("10-C.2-R2 — révocation après le k-ième effet (requête HTTP ou écriture) : rien de plus, état durable, reprise sans duplication", () => {
  for (const scenario of SCENARIOS) {
    it(`${scenario.name} : pour tout k`, async () => {
      const reference = await play(scenario, Infinity);
      const trace = names(reference.journal);
      const finalState = durable(reference.b);
      for (let k = 0; k < trace.length; k += 1) {
        const run = await play(scenario, k);
        const executed = names(run.journal);
        expect(executed, `k=${k} : effets exécutés`).toEqual(trace.slice(0, k));
        const firstDenial = run.journal.findIndex((e) => e.kind === "auth" && !e.granted);
        expect(run.journal.slice(firstDenial + 1).filter((e) => e.kind === "effect"), `k=${k} : effets après le refus`).toEqual([]);
        const engaged = effects(run.journal).some((e) => e.mutates);
        if (engaged) expect(run.result, `k=${k} : résultat`).toMatchObject({ status: "pending", reason: "reauthorization_required" });
        else expect(run.result, `k=${k} : résultat`).toEqual({ status: "denied" });
        // Jamais plus d'un prix par version chez Stripe, même interrompu.
        expect(durable(run.b).pricesPerVersion.split(",").every((n) => Number(n) <= 1), `k=${k} : un prix au plus par version`).toBe(true);
        run.b.revokeAfter = Infinity;
        await scenario.recover(run.b, run.target);
        expect(durable(run.b), `k=${k} : état après reprise`).toEqual(finalState);
      }
    }, 60_000);
  }
});

// ------------------------------------------------------------------------------------------------
// Cas ciblés : granularité réelle du SDK, recherches incomplètes, autorités autonomes.
// ------------------------------------------------------------------------------------------------

const http = (b: Bench) => b.http.emissions.map(httpName);

describe("10-C.2-R2 — inventaire : requêtes HTTP réellement émises par méthode d'administration tarifaire (SDK épinglé)", () => {
  it("retrievePrice(id) 1 GET ; retrievePrice(clé) 1 GET liste ; createPrice 1 POST ; findPricesByLookupKey 2 GET ; designatePrice 1 POST", async () => {
    const sim = new SimulatedStripeHttp(() => true);
    sim.addPrice({ id: OLD_PRICE, product: PRODUCT, lookup_key: POINTER });
    const provider = createStripeProvider({ apiKey: "rk_test_SimulatedR2Only0000", httpClient: sim.httpClient(), transportAuthorization: "required" });
    const { runWithTransportAuthorization, transportScope } = await import("@/lib/commerce/stripe/transport-authorization");
    const count = async (call: () => Promise<unknown>) => {
      const before = sim.emissions.length;
      const scope = transportScope(async () => true);
      await runWithTransportAuthorization(scope, call);
      expect(scope.emitted, "chaque émission passe par le contrôle de portée").toBe(sim.emissions.length - before);
      return sim.emissions.slice(before).map(httpName);
    };
    expect(await count(() => provider.retrievePrice({ priceId: OLD_PRICE }))).toEqual(["http.GET /v1/prices/:id"]);
    expect(await count(() => provider.retrievePrice({ lookupKey: POINTER }))).toEqual(["http.GET /v1/prices active=true"]);
    expect(await count(() => provider.createPrice({ product: PRODUCT, currency: "eur", unitAmount: 12_900, taxBehavior: "inclusive", lookupKey: "sim_inv", metadata: {} }, "heritage-price:inv"))).toEqual(["http.POST /v1/prices"]);
    expect(await count(() => provider.findPricesByLookupKey("sim_inv"))).toEqual(["http.GET /v1/prices active=true", "http.GET /v1/prices active=false"]);
    expect(await count(() => provider.designatePrice(OLD_PRICE, POINTER))).toEqual(["http.POST /v1/prices/:id"]);
  });
});

describe("10-C.2-R2 — test Codex reformulé au niveau du moteur : révocation PENDANT la première lecture de recherche", () => {
  it("seconde lecture non émise, aucune écriture, aucune conclusion d'absence, version reprenable, prix actif conservé ; puis reprise", async () => {
    const b = bench();
    const id = await uncertain129(b, false);
    b.registry.replayClosed = true;
    b.journal.length = 0;
    const before = b.http.emissions.length;
    b.http.during = (e) => {
      if (e.method === "GET" && e.active === "true") b.revokeAfter = effects(b.journal).length; // révoqué pendant la 1re lecture
    };
    const result = await b.manager.synchronize(ADMIN, id, b.reauthorize);
    b.http.during = null;
    expect(result).toMatchObject({ status: "pending", reason: "reauthorization_required" });
    expect(b.http.emissions.slice(before).map(httpName)).toEqual(["http.GET /v1/prices active=true"]);
    expect(names(b.journal)).toEqual(["registry.beginProviderRequest", "http.GET /v1/prices active=true"]);
    expect(b.registry.versions.get(id)!.state).toBe("provider_unknown");
    expect(b.registry.versions.get(id)!.failureCode).not.toBe("lookup_empty");
    expect((await b.registry.readActive())?.amountCents).toBe(11_900);
    b.revokeAfter = Infinity;
    const resumed = await b.manager.synchronize(ADMIN, id, b.reauthorize);
    expect(resumed).toMatchObject({ status: "ok", change: { state: "failed" } }); // absence conclue après DEUX lectures complètes autorisées
    expect(b.http.count("POST", "/v1/prices")).toBe(1); // aucune création à la reprise
  });
});

describe("10-C.2-R2 — recherche ou pagination incomplète : jamais une preuve d'absence", () => {
  for (const [label, rule] of [
    ["première page tronquée (has_more)", { at: "true", fault: { kind: "has_more" } }],
    ["seconde page tronquée (has_more)", { at: "false", fault: { kind: "has_more" } }],
    ["seconde lecture en erreur 500", { at: "false", fault: { kind: "server_error" } }],
    ["seconde lecture perdue (réseau)", { at: "false", fault: { kind: "processed_then_lost" } }],
  ] as const) {
    it(`${label} : pending provider_unreachable, aucune écriture d'absence, aucun nouveau prix, version reprenable`, async () => {
      const b = bench();
      const id = await uncertain129(b, false);
      b.registry.replayClosed = true;
      b.http.inject((e) => e.method === "GET" && e.active === rule.at, rule.fault);
      b.journal.length = 0;
      const result = await b.manager.synchronize(ADMIN, id, b.reauthorize);
      expect(result).toMatchObject({ status: "pending", reason: "provider_unreachable" });
      expect(names(b.journal).filter((n) => n.startsWith("registry.") && n !== "registry.beginProviderRequest")).toEqual([]);
      expect(b.registry.versions.get(id)!.state).toBe("provider_unknown");
      expect(b.http.count("POST", "/v1/prices")).toBe(1);
      expect((await b.registry.readActive())?.amountCents).toBe(11_900);
      expect(await b.manager.synchronize(ADMIN, id, b.allow)).toMatchObject({ status: "ok", change: { state: "failed" } });
    });
  }
});

describe("10-C.2-R2 — renvoi automatique du SDK après connexion fermée (ECONNRESET), même avec maxNetworkRetries 0", () => {
  it("autorisé : le renvoi passe par son propre contrôle et porte la MÊME clé d'idempotence ; un seul prix", async () => {
    const b = bench();
    b.http.inject(isCreate, { kind: "processed_then_reset" });
    const result = await b.manager.prepare(ADMIN, { requestId: REQ, source: "create", amountCents: 12_900 }, b.reauthorize);
    expect(result).toMatchObject({ status: "ok", change: { state: "verified" } });
    const posts = b.http.emissions.filter(isCreate);
    expect(posts).toHaveLength(2);
    expect(posts[0].idempotencyKey).toMatch(/^heritage-price:/);
    expect(posts[1].idempotencyKey).toBe(posts[0].idempotencyKey);
    expect(b.http.pricesForVersion(b.registry.versions.get(v129(b)!)!.versionKey)).toHaveLength(1);
  });

  it("révoqué pendant le premier POST : le renvoi n'est PAS émis ; état provider_pending ; la reprise rejoue la même clé, un seul prix", async () => {
    const b = bench();
    b.http.inject(isCreate, { kind: "processed_then_reset" });
    b.http.during = (e) => {
      if (isCreate(e)) b.revokeAfter = effects(b.journal).length;
    };
    const result = await b.manager.prepare(ADMIN, { requestId: REQ, source: "create", amountCents: 12_900 }, b.reauthorize);
    b.http.during = null;
    expect(result).toMatchObject({ status: "pending", reason: "reauthorization_required" });
    expect(b.http.emissions.filter(isCreate)).toHaveLength(1);
    const id = v129(b)!;
    expect(b.registry.versions.get(id)!.state).toBe("provider_pending");
    b.revokeAfter = Infinity;
    expect(await b.manager.synchronize(ADMIN, id, b.reauthorize)).toMatchObject({ status: "ok", change: { state: "verified" } });
    const posts = b.http.emissions.filter(isCreate);
    expect(new Set(posts.map((p) => p.idempotencyKey)).size).toBe(1);
    expect(b.http.pricesForVersion(b.registry.versions.get(id)!.versionKey)).toHaveLength(1);
  });

  it("transfert du pointeur : connexion fermée après traitement, renvoi révoqué → jamais d'activation déclarée", async () => {
    const b = bench();
    const id = await activating129(b);
    b.journal.length = 0;
    b.http.inject(isDesignate, { kind: "processed_then_reset" });
    b.http.during = (e) => {
      if (isDesignate(e)) b.revokeAfter = effects(b.journal).length;
    };
    const result = await b.manager.resumeActivation(ADMIN, id, b.reauthorize);
    b.http.during = null;
    expect(result).toMatchObject({ status: "pending", reason: "reauthorization_required" });
    expect(names(b.journal)).toEqual(["http.POST /v1/prices/:id"]);
    expect(b.registry.versions.get(id)!.state).toBe("activating");
    b.revokeAfter = Infinity;
    expect(await b.manager.resumeActivation(ADMIN, id, b.allow)).toMatchObject({ status: "ok", outcome: "activated" });
  });
});

describe("10-C.2-R2 — inspection administrative : chaque lecture est contrôlée", () => {
  it("révoqué : aucune requête émise, unavailable reauthorization_required ; autorisé : une lecture", async () => {
    const b = bench();
    expect(await b.manager.inspect(async () => false)).toEqual({ status: "unavailable", reason: "reauthorization_required" });
    expect(b.http.emissions).toHaveLength(0);
    expect(await b.manager.inspect(b.allow)).toMatchObject({ status: "coherent" });
    expect(http(b)).toEqual(["http.GET /v1/prices active=true"]);
  });
});

describe("10-C.2-R2 — autorités : fermé pour la gestion du tarif, inchangé pour les opérations autonomes", () => {
  it("client de gestion du tarif (required) hors portée : aucune émission, refus explicite", async () => {
    const sim = new SimulatedStripeHttp(() => true);
    sim.addPrice({ id: OLD_PRICE, product: PRODUCT, lookup_key: POINTER });
    const provider = createStripeProvider({ apiKey: "rk_test_SimulatedR2Only0000", httpClient: sim.httpClient(), transportAuthorization: "required" });
    await expect(provider.retrievePrice({ lookupKey: POINTER })).rejects.toBeTruthy();
    expect(sim.emissions).toHaveLength(0);
  });

  it("client d'une autorité autonome (Checkout, webhooks, rapprochement : when_scoped par défaut) : émission normale, sans session administrative", async () => {
    const sim = new SimulatedStripeHttp(() => true);
    sim.addPrice({ id: OLD_PRICE, product: PRODUCT, lookup_key: POINTER });
    const provider = createStripeProvider({ apiKey: "rk_test_SimulatedR2Only0000", httpClient: sim.httpClient() });
    expect(await provider.retrievePrice({ lookupKey: POINTER })).toMatchObject({ id: OLD_PRICE });
    expect(sim.emissions).toHaveLength(1);
  });

  it("portées concurrentes isolées : une révocation dans une décision n'affecte pas une autre décision en parallèle", async () => {
    const sim = new SimulatedStripeHttp(() => true);
    sim.addPrice({ id: OLD_PRICE, product: PRODUCT, lookup_key: POINTER });
    const provider = createStripeProvider({ apiKey: "rk_test_SimulatedR2Only0000", httpClient: sim.httpClient(), transportAuthorization: "required" });
    const { runWithTransportAuthorization, transportScope } = await import("@/lib/commerce/stripe/transport-authorization");
    const denied = transportScope(async () => false);
    const granted = transportScope(async () => true);
    const [a, c] = await Promise.allSettled([
      runWithTransportAuthorization(denied, () => provider.findPricesByLookupKey(POINTER)),
      runWithTransportAuthorization(granted, () => provider.findPricesByLookupKey(POINTER)),
    ]);
    expect(a.status).toBe("rejected");
    expect(denied).toMatchObject({ denied: true, emitted: 0 });
    expect(c.status).toBe("fulfilled");
    expect(granted.emitted).toBe(2);
    expect(sim.emissions).toHaveLength(2);
  });
});
