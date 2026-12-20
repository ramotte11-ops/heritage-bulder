import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { checkContinuity, Hh1SinkUnresolved, type Hh1Sink } from "../hh1-continuity";
import type { Decision, Signed } from "../hh1-proof";
import { FakeObjectStore, FakeStripeAnchors } from "../testing/hh1-fake-stores";
import {
  anchorBinding, anchorDecision, anchorIdempotencyKey, anchorOrderDecision, anchorValue, HH1_ANCHOR_KEY, stripeDirectIds, type Hh1StripeAnchorPort,
} from "./stripe-anchor";
import { Hh1ThirdPartyWitness } from "./third-party-witness";

// Préparation vague 4 — complément contractuel Chef 10 (ancrage) et réserve
// R3-1 (témoin chez un troisième fournisseur), sur doubles de test.

const environment = "isolated";
const epoch = randomUUID();
const payment = "pi_TestAnchor00000001";

function decisionFor(operationId: string, rank = 1, env = environment): Signed<Decision> {
  return { value: { version: 1, environment: env, epoch, rank, previous: null, operationId, generation: 1,
    candidateDigest: "c".repeat(64), accepted: true, decidedAt: "2026-02-01T12:00:00.000Z", expiresAt: null }, signature: "s".repeat(128) };
}

describe("Ancrage Stripe — unicité garantie en amont par l'autorité (complément Chef 10, §1)", () => {
  const orderId = randomUUID();
  const own = decisionFor(stripeDirectIds(environment, orderId).operationId);
  const port = () => { const p = new FakeStripeAnchors(); p.metadata.set(payment, { heritage_order_id: orderId }); return p; };

  it("seule la décision de l'opération DÉRIVÉE de la commande peut être ancrée sur son paiement", async () => {
    const p = port();
    await expect(anchorOrderDecision(p, payment, decisionFor(randomUUID()), { environment, orderId })).rejects.toThrow("does not belong");
    await expect(anchorOrderDecision(p, payment, decisionFor(own.value.operationId, 1, "other"), { environment, orderId }))
      .rejects.toThrow("does not belong");
    expect(p.writes).toBe(0);
    expect(await anchorOrderDecision(p, payment, own, { environment, orderId })).toBe("stored");
    expect(await anchorOrderDecision(p, payment, own, { environment, orderId })).toBe("exists-identical");
    expect(p.metadata.get(payment)).toEqual({ heritage_order_id: orderId, [HH1_ANCHOR_KEY]: anchorValue(own.value) });
  });

  it("écrivains concurrents LÉGITIMES : une seule valeur canonique possible, donc les mêmes octets, quel que soit l'ordre", async () => {
    const p = port();
    const results = await Promise.all(Array.from({ length: 8 }, () => anchorOrderDecision(p, payment, own, { environment, orderId })));
    expect(results.every((r) => r === "stored" || r === "exists-identical")).toBe(true);
    expect(p.metadata.get(payment)![HH1_ANCHOR_KEY]).toBe(anchorValue(own.value));
  });

  it("RÉSERVE — lecture, écriture et relecture ne suffisent pas contre deux valeurs DIFFÉRENTES : le dernier écrivain l'emporte", async () => {
    // Entrelacement défavorable : A et B lisent « absent » ; A écrit et relit ; puis B écrit.
    const metadata: Record<string, string> = {};
    let gate!: () => void;
    const bWaits = new Promise<void>((resolve) => { gate = resolve; });
    const portFor = (writer: "A" | "B"): Hh1StripeAnchorPort => ({
      readMetadata: async () => ({ ...metadata }),
      writeMetadata: async (_, entries) => {
        if (writer === "B") await bWaits;
        Object.assign(metadata, entries);
      },
    });
    const a = decisionFor(randomUUID(), 1);
    const b = decisionFor(randomUUID(), 2);
    const pendingB = anchorDecision(portFor("B"), payment, b);
    const resultA = await anchorDecision(portFor("A"), payment, a);
    gate();
    const resultB = await pendingB;
    // A croit son ancrage posé alors qu'il a été écrasé : seule l'unicité en amont (I1, I2, liaison à la commande)
    // empêche ce cas, et la continuité le révèle (le témoin ne correspond plus à la copie du rang de A).
    expect(resultA).toBe("stored");
    expect(resultB).toBe("stored");
    expect(metadata[HH1_ANCHOR_KEY]).toBe(anchorValue(b.value));
  });

  it("liaison à la commande : l'écrasement concurrent de la réserve est DÉTECTÉ (le paiement de A portant l'ancrage de B est « misbound »)", () => {
    const orderA = randomUUID();
    const orderB = randomUUID();
    const a = decisionFor(stripeDirectIds(environment, orderA).operationId, 1);
    const b = decisionFor(stripeDirectIds(environment, orderB).operationId, 2);
    expect(anchorBinding(anchorValue(a.value), a, { environment, orderId: orderA })).toBe("bound");
    // Entrelacement de la réserve ci-dessus : le paiement de A porte la valeur de B.
    expect(anchorBinding(anchorValue(b.value), b, { environment, orderId: orderA })).toBe("misbound");
    // Valeur au bon rang mais contenu différent de la copie (falsification ou rang réemployé).
    const forged = anchorValue({ ...a.value, candidateDigest: "d".repeat(64) });
    expect(anchorBinding(forged, a, { environment, orderId: orderA })).toBe("misbound");
    // Refus ancré, environnement étranger, valeur illisible ou absente.
    const refused = { ...a, value: { ...a.value, accepted: false } };
    expect(anchorBinding(anchorValue(refused.value), refused, { environment, orderId: orderA })).toBe("misbound");
    expect(anchorBinding(anchorValue(decisionFor(a.value.operationId, 1, "other").value), a, { environment, orderId: orderA })).toBe("misbound");
    expect(anchorBinding("n'importe quoi", a, { environment, orderId: orderA })).toBe("misbound");
    expect(anchorBinding(undefined, null, { environment, orderId: orderA })).toBe("misbound");
    // Aucune copie au rang désigné : la continuité tranche (trou, mode sûr), jamais une preuve.
    expect(anchorBinding(anchorValue(a.value), null, { environment, orderId: orderA })).toBe("unverifiable");
    // Appel contre une copie d'un autre rang : erreur de programmation, jamais un verdict.
    expect(() => anchorBinding(anchorValue(a.value), b, { environment, orderId: orderA })).toThrow("wrong rank");
  });

  it("clé d'idempotence Stripe : stable pour une même écriture, distincte pour une autre valeur ou un autre paiement", () => {
    const key = anchorIdempotencyKey(payment, own);
    expect(key).toMatch(/^hh1-anchor-[0-9a-f]{48}$/);
    expect(anchorIdempotencyKey(payment, own)).toBe(key);
    expect(anchorIdempotencyKey(payment, decisionFor(own.value.operationId, 2))).not.toBe(key);
    expect(anchorIdempotencyKey("pi_TestAnchor00000002", own)).not.toBe(key);
  });
});

describe("R3-1 — témoin de coupe chez un troisième fournisseur (stockage inaltérable)", () => {
  const d = (n: number) => n.toString(16).padStart(64, "0");

  it("ne recule jamais ; même rang et même digest : inchangé ; autre digest : refusé ; un objet par coupe, jamais remplacé", async () => {
    const store = new FakeObjectStore();
    const witness = new Hh1ThirdPartyWitness(store, environment);
    expect(await witness.latest(epoch)).toBeNull();
    expect(await witness.record(epoch, { rank: 3, digest: d(3) })).toBe("advanced");
    expect(await witness.record(epoch, { rank: 3, digest: d(3) })).toBe("unchanged");
    expect(await witness.record(epoch, { rank: 3, digest: d(4) })).toBe("refused");
    expect(await witness.record(epoch, { rank: 2, digest: d(2) })).toBe("unchanged");
    expect(await witness.record(epoch, { rank: 7, digest: d(7) })).toBe("advanced");
    expect(await witness.latest(epoch)).toEqual({ source: "third-party-witness", rank: 7, digest: d(7) });
    expect([...store.objects.keys()].sort()).toEqual([
      `hh1-cut/${environment}/${epoch}/000000000003.json`, `hh1-cut/${environment}/${epoch}/000000000007.json`]);
  });

  it("réponse perdue : la relecture tranche ; panne : issue inconnue, jamais une coupe supposée", async () => {
    const store = new FakeObjectStore();
    const witness = new Hh1ThirdPartyWitness(store, environment);
    store.faults.push("after");
    expect(await witness.record(epoch, { rank: 1, digest: d(1) })).toBe("advanced");
    store.faults.push("before");
    await expect(witness.record(epoch, { rank: 2, digest: d(2) })).rejects.toThrow(Hh1SinkUnresolved);
    store.down = true;
    await expect(witness.latest(epoch)).rejects.toThrow(Hh1SinkUnresolved);
  });

  it("contenu altéré ou mal placé : rejeté, jamais lu comme témoin", async () => {
    const store = new FakeObjectStore();
    const witness = new Hh1ThirdPartyWitness(store, environment);
    store.objects.set(`hh1-cut/${environment}/${epoch}/000000000005.json`, JSON.stringify({ rank: 4, digest: d(4) }));
    await expect(witness.latest(epoch)).rejects.toThrow("Invalid HH1 cut witness");
  });

  it("perte simultanée de S1, du témoin Netlify et de la base (activation SANS paiement Stripe) : le témoin tiers révèle le trou", async () => {
    const store = new FakeObjectStore();
    const witness = new Hh1ThirdPartyWitness(store, environment);
    await witness.record(epoch, { rank: 5, digest: d(5) });
    // Toutes les copies Netlify et Supabase sont revenues au rang 2 ensemble : aucune ne prouve les rangs 3 à 5.
    const rolledBack: Hh1Sink = { put: async () => "stored", read: async () => null, maxRank: async () => 0 };
    const continuity = await checkContinuity(epoch, { s2: rolledBack, s3: rolledBack }, [(await witness.latest(epoch))!],
      () => { throw new Error("aucune décision à vérifier"); });
    expect(continuity.status).toBe("gap");
  });
});
