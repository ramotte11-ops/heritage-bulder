import { describe, expect, it } from "vitest";
import { FakeStripe } from "@/lib/commerce/stripe/fake-provider";
import { PaymentProviderError, type PaymentProvider } from "@/lib/commerce/stripe/provider";
import { createPriceManager, type ManagerResult, type PriceManager } from "./price-manager";
import { MemoryRegistry } from "./memory-price-registry.test-support";
import type { PriceVersion } from "./price-registry";

/**
 * Chef 10, 10-C.2-R1 — frontières d'autorisation du moteur tarifaire.
 *
 * Chaque écriture du registre et chaque appel Stripe est un EFFET. Le
 * contrat : une réautorisation indépendante immédiatement avant CHAQUE
 * effet ; dès qu'une réautorisation est refusée, AUCUN effet de plus.
 *
 * Méthode, sans hasard : un parcours est d'abord joué sans révocation pour
 * obtenir sa trace d'effets T (n effets). Puis, pour chaque k de 0 à n-1, le
 * même parcours est rejoué avec une révocation au k-ième contrôle : les
 * effets exécutés doivent être exactement T[0..k), l'état durable celui
 * atteint après T[0..k), et une reprise autorisée doit rejoindre l'état
 * final de T sans double effet chez Stripe.
 *
 * Le registre est une doublure à états qui suit la machine à états SQL
 * (prouvée par ailleurs sur PostgreSQL réel) ; le fournisseur est le
 * simulateur Stripe du dépôt. Références et montants FICTIFS.
 */

const ADMIN = "00000000-0000-4000-8000-0000000000aa";
const PRODUCT = "prod_SimR1";
const POINTER = "sim_r1_pointer";
const OLD_PRICE = "price_SimR1Old";

type Entry = { kind: "auth"; granted: boolean } | { kind: "effect"; name: string; mutates: boolean };

/** Les effets : écritures du registre et appels Stripe (lectures comprises). */
const REGISTRY_WRITES = [
  "prepare", "beginProviderRequest", "recordProviderFailure", "recordObservation",
  "beginActivation", "completeActivation", "cancelActivation", "abandon",
] as const;
const PROVIDER_CALLS = { retrievePrice: false, createPrice: true, findPricesByLookupKey: false, designatePrice: true } as const;

// ------------------------------------------------------------- banc journalisé
interface Bench {
  journal: Entry[];
  registry: MemoryRegistry;
  fake: FakeStripe;
  manager: PriceManager;
  /**
   * Instant de la révocation, exprimé en effets : dès que `revokeAfter`
   * effets ont été envoyés, l'autorisation est retirée (Infinity = jamais).
   * Modèle indépendant du nombre de contrôles que fait le moteur.
   */
  revokeAfter: number;
  reauthorize: () => Promise<boolean>;
  allow: () => Promise<boolean>;
  oldVersion: PriceVersion | null;
}

function bench(options: { empty?: boolean } = {}): Bench {
  let clock = 0;
  const now = () => new Date(Date.UTC(2026, 11, 9, 10, 0, clock++)).toISOString();
  const journal: Entry[] = [];
  const registry = new MemoryRegistry(now, ADMIN, PRODUCT);
  const fake = new FakeStripe({ nowSeconds: 1_796_000_000, idNamespace: "R1" });
  fake.addPrice({ id: OLD_PRICE, productId: PRODUCT, unitAmount: 11_900 }, POINTER);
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
  const journaledProvider = new Proxy(fake, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      if (Object.hasOwn(PROVIDER_CALLS, prop)) {
        return (...args: unknown[]) => {
          journal.push({ kind: "effect", name: `stripe.${String(prop)}`, mutates: PROVIDER_CALLS[prop as keyof typeof PROVIDER_CALLS] });
          return value.apply(target, args);
        };
      }
      return value.bind(target);
    },
  }) as unknown as PaymentProvider;

  const b: Bench = {
    journal, registry, fake, oldVersion, revokeAfter: Infinity,
    manager: createPriceManager({ registry: journaledRegistry, provider: journaledProvider, environment: "test", productId: PRODUCT, pointerLookupKey: POINTER }),
    reauthorize: async () => {
      const granted = effects(journal).length < b.revokeAfter;
      journal.push({ kind: "auth", granted });
      return granted;
    },
    allow: async () => true,
  };
  return b;
}

const effects = (journal: Entry[]) => journal.filter((e): e is Extract<Entry, { kind: "effect" }> => e.kind === "effect");
const names = (journal: Entry[]) => effects(journal).map((e) => e.name);

/** L'état durable observable : versions (état), pointeur Stripe, prix créés chez Stripe. */
function durable(b: Bench) {
  return {
    versions: [...b.registry.versions.values()].map((v) => `${v.amountCents}:${v.state}`).join(","),
    pointer: b.fake.designated(POINTER),
    // Prix réellement créés chez Stripe, réponse reçue ou perdue : la clé propre de chaque version y désigne-t-elle un prix ?
    createdPrices: [...b.registry.versions.values()].filter((v) => b.fake.designated(v.stripeLookupKey) !== null).length,
  };
}

interface Scenario {
  name: string;
  empty?: boolean;
  /** Mise en place, sans contrôle d'autorisation ni journal compté. */
  arrange?: (b: Bench) => Promise<string | void>;
  act: (b: Bench, target: string | void) => Promise<ManagerResult>;
  /** Reprise autorisée après une interruption : doit rejoindre l'état final. */
  recover: (b: Bench, target: string | void) => Promise<unknown>;
}

const REQ = "22222222-2222-4222-8222-222222222222";
const prepared129 = (b: Bench) => [...b.registry.versions.values()].find((v) => v.amountCents === 12_900)?.versionId;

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
async function resumeOrActivate(b: Bench, id: string): Promise<void> {
  const v = b.registry.versions.get(id)!;
  if (v.state === "activating") await b.manager.resumeActivation(ADMIN, id, b.allow);
  else if (v.state === "verified") await b.manager.activate(ADMIN, id, b.registry.confirmationOf(id), b.allow);
  else await b.manager.synchronize(ADMIN, id, b.allow);
}

const SCENARIOS: Scenario[] = [
  {
    name: "préparation d'un nouveau prix (création chez Stripe)",
    act: (b) => b.manager.prepare(ADMIN, { requestId: REQ, source: "create", amountCents: 12_900 }, b.reauthorize),
    recover: async (b) => {
      const id = prepared129(b);
      if (id === undefined) await b.manager.prepare(ADMIN, { requestId: REQ, source: "create", amountCents: 12_900 }, b.allow);
      else await b.manager.synchronize(ADMIN, id, b.allow);
    },
  },
  {
    name: "retour à une version passée (reuse)",
    arrange: async (b) => {
      // 129 active, 119 retirée : le retour à 119 reprend son prix.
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
    name: "amorçage : adoption du prix désigné par Stripe",
    empty: true,
    act: (b) => b.manager.prepare(ADMIN, { requestId: REQ, source: "adopt" }, b.reauthorize),
    recover: async (b) => {
      const id = [...b.registry.versions.values()][0]?.versionId;
      if (id === undefined) await b.manager.prepare(ADMIN, { requestId: REQ, source: "adopt" }, b.allow);
      else await b.manager.synchronize(ADMIN, id, b.allow);
    },
  },
  {
    name: "reprise d'une création incertaine (rejeu, même clé)",
    arrange: async (b) => {
      b.fake.inject("createPrice", new PaymentProviderError("ambiguous", "network", null), true);
      await b.manager.prepare(ADMIN, { requestId: REQ, source: "create", amountCents: 12_900 }, b.allow);
      return prepared129(b);
    },
    act: (b, id) => b.manager.synchronize(ADMIN, id!, b.reauthorize),
    recover: (b, id) => b.manager.synchronize(ADMIN, id!, b.allow),
  },
  {
    name: "reprise après fenêtre close (recherche par clé de version)",
    arrange: async (b) => {
      b.fake.inject("createPrice", new PaymentProviderError("ambiguous", "network", null), true);
      await b.manager.prepare(ADMIN, { requestId: REQ, source: "create", amountCents: 12_900 }, b.allow);
      b.registry.replayClosed = true;
      return prepared129(b);
    },
    act: (b, id) => b.manager.synchronize(ADMIN, id!, b.reauthorize),
    recover: (b, id) => b.manager.synchronize(ADMIN, id!, b.allow),
  },
  {
    name: "création refusée définitivement par Stripe",
    arrange: async (b) => {
      b.fake.inject("createPrice", new PaymentProviderError("definitive", "invalid_request", 400));
    },
    act: (b) => b.manager.prepare(ADMIN, { requestId: REQ, source: "create", amountCents: 12_900 }, b.reauthorize),
    recover: async (b) => {
      const id = prepared129(b);
      if (id === undefined) {
        b.fake.inject("createPrice", new PaymentProviderError("definitive", "invalid_request", 400));
        await b.manager.prepare(ADMIN, { requestId: REQ, source: "create", amountCents: 12_900 }, b.allow);
      } else if (b.registry.versions.get(id)!.state !== "failed") {
        b.fake.inject("createPrice", new PaymentProviderError("definitive", "invalid_request", 400));
        await b.manager.synchronize(ADMIN, id, b.allow);
      }
    },
  },
  {
    name: "observation d'un prix disparu chez Stripe",
    arrange: (b) => verified129(b),
    act: (b, id) => {
      b.fake.inject("retrievePrice", new PaymentProviderError("definitive", "resource_missing", 404));
      return b.manager.synchronize(ADMIN, id!, b.reauthorize);
    },
    recover: async (b, id) => {
      if (b.registry.versions.get(id!)!.state !== "failed") {
        b.fake.inject("retrievePrice", new PaymentProviderError("definitive", "resource_missing", 404));
        await b.manager.synchronize(ADMIN, id!, b.allow);
      }
    },
  },
  {
    name: "confirmation et activation",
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
    name: "reprise dont le transfert du pointeur est refusé",
    arrange: async (b) => {
      const id = await activating129(b);
      b.fake.inject("designatePrice", new PaymentProviderError("definitive", "invalid_request", 400));
      return id;
    },
    act: (b, id) => b.manager.resumeActivation(ADMIN, id!, b.reauthorize),
    recover: async (b, id) => {
      if (b.registry.versions.get(id!)!.state === "activating") {
        b.fake.inject("designatePrice", new PaymentProviderError("definitive", "invalid_request", 400));
        await b.manager.resumeActivation(ADMIN, id!, b.allow);
      }
    },
  },
  {
    name: "annulation d'une activation interrompue (pointeur déjà transféré)",
    arrange: async (b) => {
      const id = await activating129(b);
      await b.fake.designatePrice(b.registry.versions.get(id)!.stripePriceRef!, POINTER);
      return id;
    },
    act: (b, id) => b.manager.cancelActivation(ADMIN, id!, b.reauthorize),
    recover: (b, id) => b.manager.cancelActivation(ADMIN, id!, b.allow),
  },
  {
    name: "abandon d'un changement vérifié",
    arrange: (b) => verified129(b),
    act: (b, id) => b.manager.abandon(ADMIN, id!, "bench", b.reauthorize),
    recover: (b, id) => b.manager.abandon(ADMIN, id!, "bench", b.allow),
  },
];

async function play(scenario: Scenario, revokeAfter: number) {
  const b = bench({ empty: scenario.empty });
  const target = await scenario.arrange?.(b);
  b.journal.length = 0;
  const callsBefore = { ...b.fake.calls };
  b.revokeAfter = revokeAfter;
  const result = await scenario.act(b, target);
  return { b, target, result, journal: [...b.journal], callsBefore };
}

/**
 * Mode preuve (R1_EVIDENCE_FILE) : pour chaque parcours et chaque frontière
 * d'effet, écrit les effets exécutés APRÈS la révocation, le résultat et
 * l'état durable, sans rien affirmer. Joué sur le candidat intact puis sur
 * la correction, il produit la matrice avant / après.
 */
describe.runIf(Boolean(process.env.R1_EVIDENCE_FILE))("10-C.2-R1 — relevé de preuves", () => {
  it("relevé exhaustif des frontières", async () => {
    const { appendFileSync, writeFileSync } = await import("node:fs");
    const file = process.env.R1_EVIDENCE_FILE!;
    writeFileSync(file, "");
    for (const scenario of SCENARIOS) {
      const trace = names((await play(scenario, Infinity)).journal);
      for (let k = 0; k < trace.length; k += 1) {
        const run = await play(scenario, k);
        const executed = names(run.journal);
        const result = run.result.status === "pending" || run.result.status === "refused" || run.result.status === "unavailable"
          ? `${run.result.status}:${run.result.reason}` : run.result.status === "ok" ? `ok:${run.result.outcome}` : run.result.status;
        appendFileSync(file, JSON.stringify({
          scenario: scenario.name, boundary: `révocation avant « ${trace[k]} » (après ${k} effet(s))`,
          unauthorizedEffects: executed.slice(k), checks: run.journal.filter((e) => e.kind === "auth").length, result, durable: durable(run.b),
        }) + "\n");
      }
    }
  });
});

describe("10-C.2-R1 — une réautorisation indépendante avant chaque effet", () => {
  for (const scenario of SCENARIOS) {
    it(`${scenario.name} : chaque effet est immédiatement précédé de son propre contrôle accordé`, async () => {
      const { journal } = await play(scenario, Infinity);
      expect(effects(journal).length, "le parcours doit produire au moins un effet").toBeGreaterThan(0);
      const unguarded = journal.flatMap((entry, i) =>
        entry.kind === "effect" && !(journal[i - 1]?.kind === "auth" && (journal[i - 1] as { granted: boolean }).granted) ? [`${i}:${entry.name}`] : []);
      expect(unguarded, "effets sans contrôle propre immédiatement avant").toEqual([]);
    });
  }
});

describe("10-C.2-R1 — révocation après le k-ième effet : aucun effet de plus, état durable cohérent, reprise", () => {
  for (const scenario of SCENARIOS) {
    it(`${scenario.name} : pour tout k`, async () => {
      const reference = await play(scenario, Infinity);
      const trace = names(reference.journal);
      const finalState = durable(reference.b);
      for (let k = 0; k < trace.length; k += 1) {
        const run = await play(scenario, k);
        const executed = names(run.journal);
        // 1. Exactement les k premiers effets, dans le même ordre, rien après le refus.
        expect(executed, `k=${k} : effets exécutés`).toEqual(trace.slice(0, k));
        const firstDenial = run.journal.findIndex((e) => e.kind === "auth" && !e.granted);
        expect(run.journal.slice(firstDenial + 1).filter((e) => e.kind === "effect"), `k=${k} : effets après le refus`).toEqual([]);
        // 2. Résultat honnête : refus net si rien n'a été engagé dans l'appel ; sinon en attente, à reprendre après réauthentification.
        const engaged = effects(run.journal).some((e) => e.mutates);
        if (engaged) expect(run.result, `k=${k} : résultat`).toMatchObject({ status: "pending", reason: "reauthorization_required" });
        else expect(run.result, `k=${k} : résultat`).toEqual({ status: "denied" });
        // 3. Une reprise autorisée rejoint l'état final, sans second prix créé chez Stripe.
        run.b.revokeAfter = Infinity;
        await scenario.recover(run.b, run.target);
        expect(durable(run.b), `k=${k} : état après reprise`).toEqual(finalState);
      }
    });
  }
});

describe("10-C.2-R1 — effet externe déjà envoyé au moment de la révocation", () => {
  it("création chez Stripe en vol pendant la révocation : le prix existe, rien n'est inscrit sans autorisation, la reprise rejoue la même clé (un seul prix)", async () => {
    const b = bench();
    b.fake.during("createPrice", () => {
      b.revokeAfter = effects(b.journal).length; // la révocation survient pendant l'appel déjà envoyé
    });
    const result = await b.manager.prepare(ADMIN, { requestId: REQ, source: "create", amountCents: 12_900 }, b.reauthorize);
    expect(result).toMatchObject({ status: "pending", reason: "reauthorization_required" });
    expect(names(b.journal)).toEqual(["registry.prepare", "registry.beginProviderRequest", "stripe.createPrice"]);
    expect(durable(b)).toEqual({ versions: "11900:active,12900:provider_pending", pointer: OLD_PRICE, createdPrices: 1 });
    b.revokeAfter = Infinity;
    const resumed = await b.manager.synchronize(ADMIN, prepared129(b)!, b.allow);
    expect(resumed).toMatchObject({ status: "ok", change: { state: "verified" } });
    expect(new Set([...b.registry.versions.values()].map((v) => v.stripePriceRef).filter(Boolean)).size).toBe(2);
  });

  it("réponse Stripe perdue puis second facteur expiré : état incertain durable, puis réauthentification et rejeu idempotent", async () => {
    const b = bench();
    b.fake.inject("createPrice", new PaymentProviderError("ambiguous", "network", null), true);
    b.revokeAfter = 3; // prepare, begin, create (réponse perdue) envoyés ; l'autorisation tombe avant l'inscription de l'incertitude
    const result = await b.manager.prepare(ADMIN, { requestId: REQ, source: "create", amountCents: 12_900 }, b.reauthorize);
    expect(result).toMatchObject({ status: "pending", reason: "reauthorization_required" });
    expect(durable(b)).toEqual({ versions: "11900:active,12900:provider_pending", pointer: OLD_PRICE, createdPrices: 1 });
    b.revokeAfter = Infinity; // réauthentification
    const resumed = await b.manager.synchronize(ADMIN, prepared129(b)!, b.reauthorize);
    expect(resumed).toMatchObject({ status: "ok", change: { state: "verified" } });
    expect(b.fake.calls.createPrice).toBe(2); // rejeu de la MÊME clé : Stripe rend le même prix
    expect(b.fake.price(b.registry.versions.get(prepared129(b)!)!.stripePriceRef!)?.unitAmount).toBe(12_900);
  });

  it("transfert du pointeur en vol pendant la révocation : l'activation n'est jamais déclarée, l'achat reste fermé jusqu'à la reprise autorisée", async () => {
    const b = bench();
    const id = await activating129(b);
    b.journal.length = 0;
    b.fake.during("designatePrice", () => {
      b.revokeAfter = effects(b.journal).length;
    });
    const result = await b.manager.resumeActivation(ADMIN, id, b.reauthorize);
    expect(result).toMatchObject({ status: "pending", reason: "reauthorization_required" });
    expect(names(b.journal)).toEqual(["stripe.designatePrice"]);
    // Le pointeur a bougé chez Stripe, la base n'a pas activé : divergence visible (achat fermé), jamais présentée comme réussie.
    expect(durable(b)).toMatchObject({ versions: "11900:active,12900:activating", pointer: b.registry.versions.get(id)!.stripePriceRef });
    b.revokeAfter = Infinity;
    expect(await b.manager.resumeActivation(ADMIN, id, b.allow)).toMatchObject({ status: "ok", outcome: "activated" });
  });
});
