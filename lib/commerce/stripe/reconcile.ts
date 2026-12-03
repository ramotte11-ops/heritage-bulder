import type { AbsenceInventory, ClaimedOrder, CommerceRepository } from "./commerce-repository";
import { createPaymentSync } from "./payment-sync";
import type { CommerceEnvironment } from "./normalize";
import { PaymentProviderError, isProviderError, type PaymentProvider } from "./provider";

/**
 * SERVER ONLY. 10-C.1-B (B6) — rapprochement et reprise, BORNÉS.
 *
 * Désactivé par défaut (HERITAGE_COMMERCE_RECONCILE, runtime.ts). Une
 * exécution :
 *  1. revendique un lot de commandes dues (bail SQL, SKIP LOCKED) :
 *     - `creating` abandonnée → `unknown` (jamais « échouée ») ;
 *     - `unknown` : rejeu IDENTIQUE (même clé, mêmes paramètres) tant que la
 *       fenêtre est ouverte et que l'hommage peut encore être proposé ;
 *       sinon inventaire paginé des sessions → session retrouvée (appliquée)
 *       ou preuve d'absence soumise au SQL, seul juge (exhaustivité, marges,
 *       échéance passée). Inventaire incomplet : rien n'est conclu ;
 *     - `open` à expirer (hommage fermé, déjà complet, incident bloquant) :
 *       expiration chez Stripe, puis relecture ;
 *     - `open` / `processing` : relecture ;
 *  2. revendique un lot d'événements non traités et les traite ;
 *  3. revendique un lot d'encaissements orphelins et relit leur session.
 *
 * Bornes : tailles de lots, nombre de pages d'inventaire et BUDGET d'appels
 * fournisseur par exécution (au-delà : arrêt propre, reprise au prochain
 * passage). Chaque appel SQL est sa propre transaction : aucun appel
 * fournisseur sous verrou PostgreSQL. Aucune tentative incertaine n'est
 * libérée au seul passage du temps : seul `resolve_checkout_order_absent_v1`
 * peut conclure à l'absence.
 */

export interface ReconcileLimits {
  orders: number;
  events: number;
  orphans: number;
  /** Pages d'inventaire (100 sessions chacune) pour UNE commande. */
  inventoryPages: number;
  /** Appels fournisseur au plus, toute l'exécution comprise. */
  providerCalls: number;
}

export const DEFAULT_RECONCILE_LIMITS: ReconcileLimits = { orders: 20, events: 20, orphans: 10, inventoryPages: 10, providerCalls: 120 };

/** Marge d'inventaire : 5 min exigées par le SQL (`absence_inventory_margin`) + 1 min. */
const INVENTORY_MARGIN_MS = 6 * 60_000;

export interface ReconcileSummary {
  orders: number;
  replayed: number;
  inventories: number;
  absenceProven: number;
  expired: number;
  events: number;
  orphans: number;
  budgetExhausted: boolean;
}

export interface ReconcileDeps {
  provider: PaymentProvider;
  repository: CommerceRepository;
  environment: CommerceEnvironment;
  now: () => number;
  log?: (event: Record<string, string | number | boolean>) => void;
}

const PROVIDER_METHODS: ReadonlyArray<keyof PaymentProvider> = [
  "retrievePrice",
  "createCheckoutSession",
  "retrieveCheckoutSession",
  "expireCheckoutSession",
  "listCheckoutSessions",
  "retrievePaymentIntent",
  "retrieveRefund",
  "listRefundsForCharge",
  "retrieveDispute",
];

/** Fournisseur compté : au-delà du budget, chaque appel échoue en « temporary ». */
export function budgetedProvider(provider: PaymentProvider, budget: number): { provider: PaymentProvider; exhausted: () => boolean } {
  let remaining = budget;
  let exhausted = false;
  const wrapped = {} as PaymentProvider;
  // Liste EXPLICITE : sur une instance de classe, les méthodes vivent sur le
  // prototype et `Object.keys` ne les verrait pas (appel muet « not a function »).
  for (const key of PROVIDER_METHODS) {
    const original = provider[key] as (...args: unknown[]) => Promise<unknown>;
    (wrapped as unknown as Record<string, unknown>)[key] = async (...args: unknown[]) => {
      if (remaining <= 0) {
        exhausted = true;
        throw new PaymentProviderError("temporary", "budget_exhausted");
      }
      remaining -= 1;
      return original.apply(provider, args);
    };
  }
  return { provider: wrapped, exhausted: () => exhausted };
}

export async function runCommerceReconcile(deps: ReconcileDeps, limits: ReconcileLimits = DEFAULT_RECONCILE_LIMITS): Promise<ReconcileSummary> {
  const { provider, exhausted } = budgetedProvider(deps.provider, limits.providerCalls);
  const { repository, now } = deps;
  // La relecture passe, elle aussi, par le fournisseur compté.
  const sync = createPaymentSync({ provider, repository, environment: deps.environment, now });
  const log = deps.log ?? (() => {});
  const summary: ReconcileSummary = { orders: 0, replayed: 0, inventories: 0, absenceProven: 0, expired: 0, events: 0, orphans: 0, budgetExhausted: false };

  async function replay(order: ClaimedOrder): Promise<boolean> {
    const replayed = await repository.beginReplay(order.orderId);
    if (replayed.outcome !== "replay") return false;
    summary.replayed += 1;
    try {
      const created = await provider.createCheckoutSession(replayed.createParams, replayed.idempotencyKey);
      if (created.clientReferenceId === order.orderId && created.url !== null && created.expiresAt === replayed.createParams.expires_at) {
        await repository.recordSession(order.orderId, created.id, created.url, new Date(created.expiresAt * 1000).toISOString());
      }
    } catch {
      // Issue d'un rejeu : ne prouve RIEN (correction C) ; la commande reste incertaine.
    }
    return true;
  }

  async function inventory(order: ClaimedOrder): Promise<void> {
    const timeline = await repository.readOrderTimeline(order.orderId);
    if (timeline === null || timeline.paymentState !== "unknown") return;
    const nowMs = now();
    const fromMs = Date.parse(timeline.createStartedAt) - INVENTORY_MARGIN_MS;
    const toMs = Math.floor(nowMs / 1000) * 1000;
    // Fenêtre pas encore close après la dernière tentative : rien à prouver.
    if (toMs < Date.parse(timeline.lastCreateAttemptAt) + INVENTORY_MARGIN_MS) return;
    summary.inventories += 1;
    const createdGte = Math.floor(fromMs / 1000);
    const createdLte = Math.floor(toMs / 1000);
    const matched: Array<{ id: string; created: number }> = [];
    let examined = 0;
    let complete = false;
    let startingAfter: string | undefined;
    try {
      for (let page = 0; page < limits.inventoryPages; page += 1) {
        const result = await provider.listCheckoutSessions({ createdGte, createdLte, startingAfter, limit: 100 });
        for (const session of result.sessions) {
          examined += 1;
          if (session.clientReferenceId === order.orderId || session.metadataOrderId === order.orderId) matched.push({ id: session.id, created: session.created });
        }
        if (!result.hasMore) {
          complete = true;
          break;
        }
        if (result.sessions.length === 0) break;
        startingAfter = result.sessions[result.sessions.length - 1].id;
      }
    } catch (error) {
      // Pagination interrompue (réseau, limite, budget) : inventaire incomplet.
      complete = false;
      if (!isProviderError(error)) throw error;
    }
    if (matched.length > 0) {
      // Session retrouvée (tardivement, voire plusieurs : inventaire contradictoire).
      // Chacune est appliquée ; le SQL signale tout conflit. Jamais de preuve d'absence.
      matched.sort((a, b) => a.created - b.created);
      for (const session of matched) await sync.syncSession(session.id, "inventory");
      return;
    }
    const proof: AbsenceInventory = {
      complete,
      created_from: new Date(createdGte * 1000).toISOString(),
      created_to: new Date(createdLte * 1000).toISOString(),
      sessions_examined: examined,
      matched: 0,
    };
    const resolved = await repository.resolveAbsent(order.orderId, proof);
    if (resolved.outcome === "absent") summary.absenceProven += 1;
    log({ event: "commerce_inventory", complete, examined, outcome: resolved.outcome });
  }

  async function reconcileOrder(order: ClaimedOrder): Promise<void> {
    switch (order.paymentState) {
      case "creating":
        await repository.markUnknown(order.orderId, "stale_creating");
        return;
      case "unknown":
        if (order.replayOpen && (await replay(order))) return;
        await inventory(order);
        return;
      case "open":
        if (order.checkoutSessionId === null) return;
        if (order.mustExpire) {
          try {
            await provider.expireCheckoutSession(order.checkoutSessionId);
            summary.expired += 1;
          } catch (error) {
            // Déjà payée ou expirée : la relecture tranche. Sinon : prochain passage.
            if (!isProviderError(error) || error.kind !== "definitive") return;
          }
        }
        await sync.syncSession(order.checkoutSessionId, "reconcile");
        return;
      case "processing":
        if (order.checkoutSessionId !== null) await sync.syncSession(order.checkoutSessionId, "reconcile");
        return;
      default:
        return;
    }
  }

  for (const order of await repository.claimOrders(limits.orders)) {
    if (exhausted()) break;
    summary.orders += 1;
    await reconcileOrder(order);
  }

  if (!exhausted()) {
    for (const event of await repository.claimEvents(limits.events, 300)) {
      // Budget épuisé : le bail des événements restants expirera, ils seront repris.
      if (exhausted()) break;
      summary.events += 1;
      const outcome = await sync.processEvent(event);
      await repository.finishEvent(event.eventId, event.claimToken, outcome.result, outcome.code);
    }
  }

  if (!exhausted()) {
    for (const orphan of await repository.claimOrphans(limits.orphans)) {
      if (exhausted()) break;
      summary.orphans += 1;
      if (orphan.checkoutSessionId !== null) await sync.syncSession(orphan.checkoutSessionId, "orphan");
    }
  }

  summary.budgetExhausted = exhausted();
  log({ event: "commerce_reconcile", ...summary });
  return summary;
}
