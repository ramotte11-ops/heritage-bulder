import type { AbsenceInventory, ClaimedOrder, CommerceRepository } from "./commerce-repository";
import { createPaymentSync } from "./payment-sync";
import type { CommerceEnvironment } from "./normalize";
import { PaymentProviderError, isCoherentCreatedCheckoutSession, isProviderError, type PaymentProvider } from "./provider";

/**
 * SERVER ONLY. 10-C.1-B (B6), consolidé 10-C.1-B-R1 (R2, R3) — rapprochement
 * et reprise, BORNÉS en nombre ET en durée.
 *
 * Désactivé par défaut (HERITAGE_COMMERCE_RECONCILE, runtime.ts). Une
 * exécution :
 *  1. revendique un lot de commandes dues (bail SQL, SKIP LOCKED) :
 *     - `creating` abandonnée → `unknown` (jamais « échouée ») ;
 *     - `unknown` : rejeu IDENTIQUE (même clé, mêmes paramètres) tant que la
 *       fenêtre est ouverte et que l'hommage peut encore être proposé ;
 *       sinon inventaire des sessions (R3, ci-dessous) ;
 *     - `open` à expirer (hommage fermé, déjà complet, incident bloquant) :
 *       expiration chez Stripe, puis relecture ;
 *     - `open` / `processing` : relecture ;
 *  2. revendique un lot d'événements non traités et les traite ;
 *  3. revendique un lot d'encaissements orphelins et relit leur session.
 *
 * R2 — deux budgets complémentaires :
 *  - nombre d'appels fournisseur (`providerCalls`) ;
 *  - DURÉE globale (`deadlineMs`, 20 s par défaut, réglable de 5 à 25 s :
 *    une fonction planifiée Netlify est arrêtée à 30 s). Une réserve finale
 *    (`writeReserveMs`) est gardée pour terminer les écritures en cours ;
 *    aucune opération nouvelle (commande, événement, orphelin, page, appel)
 *    n'est commencée quand le temps restant ne la permet plus ; chaque appel
 *    reçoit un délai individuel au plus égal au temps restant hors réserve
 *    (`maxCallMs` au plus), transmis au SDK et imposé par course.
 *  Une opération interrompue n'est jamais classée définitivement : appel
 *  coupé = erreur « ambiguous » (il a pu s'exécuter chez Stripe), événement =
 *  « retry », inventaire = incomplet. Les commandes, événements et orphelins
 *  revendiqués mais non traités sont repris à l'expiration de leur bail.
 *
 * R3 — preuve d'absence : voir `inventory()`. Exhaustivité du parcours,
 * couverture de la fenêtre et cohérence sont vérifiées séparément ; puis,
 * tant que l'exhaustivité de l'inventaire Stripe (H-INV) n'est pas établie
 * par une recette réelle, AUCUNE absence ne libère une commande LIVE : elle
 * reste bloquée, reprise, et signalée (incident SQL après un jour).
 *
 * Chaque appel SQL est sa propre transaction : aucun appel fournisseur sous
 * verrou PostgreSQL. Aucune tentative incertaine n'est libérée au seul
 * passage du temps : seul `resolve_checkout_order_absent_v1` conclut.
 */

export interface ReconcileLimits {
  orders: number;
  events: number;
  orphans: number;
  /** Pages d'inventaire (100 sessions chacune) pour UN parcours d'UNE commande. */
  inventoryPages: number;
  /** Appels fournisseur au plus, toute l'exécution comprise. */
  providerCalls: number;
  /** Durée totale d'une exécution (ms). */
  deadlineMs: number;
  /** Réserve finale, jamais entamée par une opération nouvelle (ms). */
  writeReserveMs: number;
  /** Délai maximal d'un appel fournisseur (ms). */
  maxCallMs: number;
  /** En deçà de ce délai disponible, aucun appel n'est commencé (ms). */
  minCallMs: number;
}

export const DEFAULT_RECONCILE_LIMITS: ReconcileLimits = {
  orders: 20,
  events: 20,
  orphans: 10,
  inventoryPages: 10,
  providerCalls: 120,
  deadlineMs: 20_000,
  writeReserveMs: 4_000,
  maxCallMs: 8_000,
  minCallMs: 1_500,
};

/** Marge d'inventaire : 5 min exigées par le SQL (`absence_inventory_margin`) + 1 min. */
const INVENTORY_MARGIN_MS = 6 * 60_000;
/**
 * R3 — les dernières minutes ne sont jamais inventoriées : une session créée
 * juste avant la lecture pourrait ne pas encore figurer dans la liste.
 */
export const INVENTORY_SETTLE_MS = 5 * 60_000;

/** Horloge d'une exécution (R2). */
export interface RunClock {
  remainingMs(): number;
  /** Une opération nouvelle peut-elle commencer ? */
  canStart(): boolean;
  /** Délai à accorder à l'appel qui commence. */
  callTimeoutMs(): number;
}

export function createRunClock(now: () => number, limits: Pick<ReconcileLimits, "deadlineMs" | "writeReserveMs" | "maxCallMs" | "minCallMs">): RunClock {
  const endsAt = now() + limits.deadlineMs;
  const remainingMs = () => endsAt - now();
  return {
    remainingMs,
    canStart: () => remainingMs() - limits.writeReserveMs >= limits.minCallMs,
    callTimeoutMs: () => Math.max(1, Math.min(limits.maxCallMs, remainingMs() - limits.writeReserveMs)),
  };
}

export type ReconcileStop = "call_budget" | "time_budget" | null;

export interface ReconcileSummary {
  orders: number;
  replayed: number;
  inventories: number;
  absenceProven: number;
  /** Inventaires cohérents NON retenus comme preuve (H-INV non levée). */
  absenceUntrusted: number;
  expired: number;
  events: number;
  orphans: number;
  budgetExhausted: boolean;
  stoppedBy: ReconcileStop;
}

export interface ReconcileDeps {
  provider: PaymentProvider;
  repository: CommerceRepository;
  environment: CommerceEnvironment;
  now: () => number;
  log?: (event: Record<string, string | number | boolean>) => void;
  /** Horloge partagée avec l'adaptateur réel (délai par requête). */
  clock?: RunClock;
  /**
   * R3 — `true` seulement sur GO PO, une fois H-INV levée par une recette
   * réelle (HERITAGE_COMMERCE_ABSENCE_PROOF=trusted). En `test`, l'absence
   * cohérente est retenue (aucun argent réel).
   */
  absenceProofTrusted?: boolean;
  /** S2 — preuve indépendante d'une attribution (voir PaymentSyncDeps.afterGrant). */
  afterGrant?: (sessionId: string) => Promise<boolean>;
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

/**
 * Fournisseur compté (et, avec une horloge, minuté) : au-delà du budget
 * d'appels ou du temps disponible, chaque appel échoue en « temporary » sans
 * partir ; un appel qui dépasse son délai échoue en « ambiguous ».
 */
export function budgetedProvider(
  provider: PaymentProvider,
  budget: number,
  clock?: RunClock,
): { provider: PaymentProvider; exhausted: () => boolean; stoppedBy: () => ReconcileStop } {
  let remaining = budget;
  let stop: ReconcileStop = null;
  const wrapped = {} as PaymentProvider;
  // Liste EXPLICITE : sur une instance de classe, les méthodes vivent sur le
  // prototype et `Object.keys` ne les verrait pas (appel muet « not a function »).
  for (const key of PROVIDER_METHODS) {
    const original = provider[key] as (...args: unknown[]) => Promise<unknown>;
    (wrapped as unknown as Record<string, unknown>)[key] = async (...args: unknown[]) => {
      if (remaining <= 0) {
        stop ??= "call_budget";
        throw new PaymentProviderError("temporary", "budget_exhausted");
      }
      if (clock && !clock.canStart()) {
        stop ??= "time_budget";
        throw new PaymentProviderError("temporary", "time_budget");
      }
      remaining -= 1;
      const call = original.apply(provider, args);
      if (!clock) return call;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new PaymentProviderError("ambiguous", "deadline")), clock.callTimeoutMs());
      });
      try {
        return await Promise.race([call, deadline]);
      } finally {
        clearTimeout(timer);
        // La réponse d'un appel abandonné est ignorée, jamais une erreur non gérée.
        call.catch(() => {});
      }
    };
  }
  return { provider: wrapped, exhausted: () => stop !== null, stoppedBy: () => stop };
}

interface InventoryPass {
  complete: boolean;
  reason: string | null;
  ids: Set<string>;
  matched: Array<{ id: string; created: number }>;
  examined: number;
}

export async function runCommerceReconcile(deps: ReconcileDeps, limits: ReconcileLimits = DEFAULT_RECONCILE_LIMITS): Promise<ReconcileSummary> {
  const clock = deps.clock ?? createRunClock(deps.now, limits);
  const budget = budgetedProvider(deps.provider, limits.providerCalls, clock);
  const { provider } = budget;
  const { repository, now } = deps;
  // La relecture passe, elle aussi, par le fournisseur compté et minuté.
  const sync = createPaymentSync({ provider, repository, environment: deps.environment, now, afterGrant: deps.afterGrant });
  const log = deps.log ?? (() => {});
  const trusted = deps.environment === "test" || deps.absenceProofTrusted === true;
  const summary: ReconcileSummary = {
    orders: 0,
    replayed: 0,
    inventories: 0,
    absenceProven: 0,
    absenceUntrusted: 0,
    expired: 0,
    events: 0,
    orphans: 0,
    budgetExhausted: false,
    stoppedBy: null,
  };
  let timeStop = false;
  const stopped = (): boolean => {
    if (budget.exhausted()) return true;
    if (!clock.canStart()) timeStop = true;
    return timeStop;
  };

  async function replay(order: ClaimedOrder): Promise<boolean> {
    const replayed = await repository.beginReplay(order.orderId);
    if (replayed.outcome !== "replay") return false;
    summary.replayed += 1;
    try {
      const created = await provider.createCheckoutSession(replayed.createParams, replayed.idempotencyKey);
      if (isCoherentCreatedCheckoutSession(created, order.orderId, replayed.createParams.expires_at, deps.environment)) {
        await repository.recordSession(order.orderId, created.id, created.url, new Date(created.expiresAt * 1000).toISOString());
      }
    } catch {
      // Issue d'un rejeu : ne prouve RIEN (correction C) ; la commande reste incertaine.
    }
    return true;
  }

  /**
   * UN parcours de l'inventaire sur [gte, lte]. Incomplet dès qu'un fait
   * empêche de garantir le parcours : erreur, budget, page vide annonçant une
   * suite, curseur répété, objet répété, objet hors fenêtre ou d'un autre
   * mode, limite de pages.
   */
  async function inventoryPass(orderId: string, createdGte: number, createdLte: number): Promise<InventoryPass> {
    const pass: InventoryPass = { complete: false, reason: null, ids: new Set(), matched: [], examined: 0 };
    const cursors = new Set<string>();
    let startingAfter: string | undefined;
    const live = deps.environment === "live";
    try {
      for (let page = 0; page < limits.inventoryPages; page += 1) {
        if (stopped()) return { ...pass, reason: "budget" };
        const result = await provider.listCheckoutSessions({ createdGte, createdLte, startingAfter, limit: 100 });
        if (result.sessions.length === 0 && result.hasMore) return { ...pass, reason: "empty_page" };
        for (const session of result.sessions) {
          if (session.clientReferenceId === orderId || session.metadataOrderId === orderId) pass.matched.push({ id: session.id, created: session.created });
          if (pass.ids.has(session.id)) return { ...pass, reason: "duplicate" };
          if (session.created < createdGte || session.created > createdLte) return { ...pass, reason: "out_of_window" };
          if (session.livemode !== live) return { ...pass, reason: "livemode" };
          pass.ids.add(session.id);
          pass.examined += 1;
        }
        if (!result.hasMore) return { ...pass, complete: true };
        const next = result.sessions[result.sessions.length - 1].id;
        if (cursors.has(next)) return { ...pass, reason: "repeated_cursor" };
        cursors.add(next);
        startingAfter = next;
      }
      return { ...pass, reason: "truncated" };
    } catch (error) {
      if (!isProviderError(error)) throw error;
      return { ...pass, reason: error.code === "budget_exhausted" || error.code === "time_budget" ? "budget" : "provider_error" };
    }
  }

  /**
   * R3 — preuve d'absence, distinguée en quatre conditions, TOUTES requises :
   *  1. couverture : fenêtre [création − 6 min, maintenant − 5 min], close
   *     au moins 6 min après la dernière tentative (le SQL exige 5 min) ;
   *  2. exhaustivité technique : un parcours mené jusqu'à `has_more = false`
   *     sans anomalie (voir `inventoryPass`) ;
   *  3. cohérence : un SECOND parcours complet rend exactement le même
   *     ensemble de sessions (un objet apparu ou disparu entre-temps =
   *     inventaire contradictoire) ;
   *  4. garantie fournisseur : l'exhaustivité de `checkout.sessions.list` par
   *     fenêtre de création n'est pas documentée par Stripe (ordre non
   *     documenté) — hypothèse H-INV. Tant qu'elle n'est pas levée, une
   *     absence en LIVE n'est jamais soumise comme complète.
   * Toute session de la commande retrouvée (par l'un ou l'autre parcours,
   * même expirée) est appliquée ; jamais de preuve d'absence alors.
   */
  async function inventory(order: ClaimedOrder): Promise<void> {
    const timeline = await repository.readOrderTimeline(order.orderId);
    if (timeline === null || timeline.paymentState !== "unknown") return;
    const fromMs = Date.parse(timeline.createStartedAt) - INVENTORY_MARGIN_MS;
    const toMs = Math.floor((now() - INVENTORY_SETTLE_MS) / 1000) * 1000;
    // Fenêtre pas encore close après la dernière tentative : rien à prouver.
    if (toMs < Date.parse(timeline.lastCreateAttemptAt) + INVENTORY_MARGIN_MS) return;
    summary.inventories += 1;
    const createdGte = Math.floor(fromMs / 1000);
    const createdLte = Math.floor(toMs / 1000);

    const first = await inventoryPass(order.orderId, createdGte, createdLte);
    let second: InventoryPass | null = null;
    if (first.complete && first.matched.length === 0) second = await inventoryPass(order.orderId, createdGte, createdLte);

    const matched = new Map<string, number>();
    for (const found of [...first.matched, ...(second?.matched ?? [])]) matched.set(found.id, found.created);
    if (matched.size > 0) {
      // Session retrouvée (tardivement, après expiration, voire plusieurs :
      // inventaire contradictoire). Chacune est appliquée ; le SQL signale
      // tout conflit. Jamais de preuve d'absence.
      for (const [id] of [...matched].sort((a, b) => a[1] - b[1])) await sync.syncSession(id, "inventory");
      log({ event: "commerce_inventory", outcome: "session_found", sessions: matched.size });
      return;
    }

    let reason = first.reason ?? second?.reason ?? null;
    const consistent =
      first.complete && second !== null && second.complete && second.ids.size === first.ids.size && [...second.ids].every((id) => first.ids.has(id));
    if (first.complete && second !== null && second.complete && !consistent) reason = "contradictory";
    const proven = consistent && trusted;
    if (consistent && !trusted) {
      reason = "provider_guarantee_unproven";
      summary.absenceUntrusted += 1;
    }
    const proof: AbsenceInventory = {
      complete: proven,
      created_from: new Date(createdGte * 1000).toISOString(),
      created_to: new Date(createdLte * 1000).toISOString(),
      sessions_examined: first.examined,
      matched: 0,
    };
    const resolved = await repository.resolveAbsent(order.orderId, proof);
    if (resolved.outcome === "absent") summary.absenceProven += 1;
    log({ event: "commerce_inventory", complete: proven, examined: first.examined, reason: reason ?? "none", outcome: resolved.outcome });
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

  // Bail des événements : la durée de l'exécution + 30 s ; un événement
  // revendiqué mais non traité (arrêt) est repris dès l'expiration du bail.
  const eventLeaseSeconds = Math.max(30, Math.ceil(limits.deadlineMs / 1000) + 30);

  if (!stopped()) {
    for (const order of await repository.claimOrders(limits.orders)) {
      if (stopped()) break;
      summary.orders += 1;
      await reconcileOrder(order);
    }
  }

  if (!stopped()) {
    for (const event of await repository.claimEvents(limits.events, eventLeaseSeconds)) {
      if (stopped()) break;
      summary.events += 1;
      const outcome = await sync.processEvent(event);
      await repository.finishEvent(event.eventId, event.claimToken, outcome.result, outcome.code);
    }
  }

  if (!stopped()) {
    for (const orphan of await repository.claimOrphans(limits.orphans)) {
      if (stopped()) break;
      summary.orphans += 1;
      if (orphan.checkoutSessionId !== null) await sync.syncSession(orphan.checkoutSessionId, "orphan");
    }
  }

  summary.stoppedBy = budget.stoppedBy() ?? (timeStop ? "time_budget" : null);
  summary.budgetExhausted = summary.stoppedBy === "call_budget";
  log({ event: "commerce_reconcile", ...summary, stoppedBy: summary.stoppedBy ?? "none" });
  return summary;
}
