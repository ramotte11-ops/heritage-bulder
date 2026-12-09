import type { CommerceEnvironment } from "@/lib/commerce/stripe/normalize";
import { isProviderError, type PaymentProvider, type PriceCreateRequest, type ProviderPrice } from "@/lib/commerce/stripe/provider";
import { runWithTransportAuthorization, transportScope } from "@/lib/commerce/stripe/transport-authorization";
import type { ActivePrice, ChangeResult, PriceChangeRead, PriceObservation, PriceRegistry, PriceVersion, PriceVersionPage } from "./price-registry";

/**
 * SERVER ONLY. Chef 10, 10-C.2 — orchestration d'un changement de tarif :
 * le registre (base) décide, Stripe exécute, et chaque étape intermédiaire
 * est DURABLE avant l'appel réseau suivant.
 *
 *   1. lecture du tarif en vigueur          current()
 *   2. préparation d'un nouveau montant     prepare()       → prepared
 *   3. vérification chez Stripe             synchronize()   → verified | failed
 *        create : création d'un NOUVEAU prix (Stripe interdit de modifier un
 *        montant), clé d'idempotence de la version, rejeu dans la fenêtre,
 *        puis recherche par la clé propre à la version ;
 *        reuse / adopt : relecture d'un prix existant.
 *   4. confirmation explicite               activate(confirmation)
 *   5. activation sécurisée                 → activating → pointeur transféré
 *                                             chez Stripe → relu → active
 *   6. relecture du résultat                status()
 *   7. historique                           history() / status().history
 *
 * Un échec ne rend jamais le prix incohérent : tant que l'activation n'est
 * pas inscrite, l'ancien tarif reste celui de la base ; si le pointeur
 * Stripe a déjà bougé, le parcours de paiement constate la divergence et
 * devient indisponible (aucun montant non fiable n'est proposé) jusqu'à la
 * reprise (`resumeActivation`) ou au retour arrière (`cancelActivation`).
 *
 * Ce module ne connaît PAS l'autorisation : il reçoit un auteur déjà
 * autorisé et une `reauthorize()` rappelée avant chaque mutation
 * (lib/admin/price-access.ts).
 */

export interface PriceManagerDeps {
  registry: PriceRegistry;
  provider: PaymentProvider;
  environment: CommerceEnvironment;
  productId: string;
  pointerLookupKey: string;
}

export type ManagerResult =
  | { status: "ok"; change: PriceVersion; outcome: string; issues?: string[] }
  | { status: "refused"; reason: string }
  | { status: "pending"; reason: string; change: PriceVersion | null }
  | { status: "not_found" }
  | { status: "denied" }
  | { status: "unavailable"; reason: string };

export type InspectResult =
  | { status: "coherent"; active: ActivePrice; pointer: { priceId: string; amountCents: number | null } }
  | { status: "divergent"; active: ActivePrice | null; pointer: { priceId: string; amountCents: number | null } | null; issues: string[] }
  | { status: "no_active_price"; pointer: { priceId: string; amountCents: number | null } | null }
  | { status: "unavailable"; reason: string };

export interface PrepareInput {
  requestId: string;
  source: "create" | "reuse" | "adopt";
  /** create / reuse : montant TTC en centimes (entier). adopt : lu chez Stripe. */
  amountCents?: number;
  reuseVersionId?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONFIRMATION = /^[0-9a-f]{64}$/;
const REASON = /^[a-z0-9_]{1,64}$/;

export function observationOf(price: ProviderPrice): PriceObservation {
  return {
    price_id: price.id,
    product_id: price.productId,
    product_active: price.productActive,
    active: price.active,
    type: price.type,
    billing_scheme: price.billingScheme,
    currency: price.currency,
    unit_amount: price.unitAmount,
    tax_behavior: price.taxBehavior,
    livemode: price.livemode,
    metadata_version: price.metadataVersion,
  };
}

/** Les paramètres EXACTS de création, déduits des seuls faits immuables de la version. */
export function priceCreateRequest(change: PriceVersion, environment: CommerceEnvironment): PriceCreateRequest {
  return {
    product: change.stripeProductRef,
    currency: "eur",
    unitAmount: change.amountCents,
    taxBehavior: "inclusive",
    lookupKey: change.stripeLookupKey,
    metadata: { heritage_price_version: change.versionKey, heritage_environment: environment, heritage_offer: "complete" },
  };
}

function fromChange(result: ChangeResult): ManagerResult {
  switch (result.outcome) {
    case "not_found":
      return { status: "not_found" };
    case "refused":
      return { status: "refused", reason: result.reason };
    case "not_applicable":
      return { status: "refused", reason: `state_${result.state}` };
    default:
      return { status: "ok", change: result.change, outcome: result.outcome, ...("issues" in result && result.issues ? { issues: result.issues } : {}) };
  }
}

export interface PriceManager {
  current(): Promise<ActivePrice | null>;
  prepare(actor: string, input: PrepareInput, reauthorize: () => Promise<boolean>): Promise<ManagerResult>;
  synchronize(actor: string, versionId: string, reauthorize: () => Promise<boolean>): Promise<ManagerResult>;
  activate(actor: string, versionId: string, confirmation: string, reauthorize: () => Promise<boolean>): Promise<ManagerResult>;
  resumeActivation(actor: string, versionId: string, reauthorize: () => Promise<boolean>): Promise<ManagerResult>;
  cancelActivation(actor: string, versionId: string, reauthorize: () => Promise<boolean>): Promise<ManagerResult>;
  abandon(actor: string, versionId: string, reason: string, reauthorize: () => Promise<boolean>): Promise<ManagerResult>;
  status(versionId: string): Promise<PriceChangeRead | null>;
  history(limit: number, cursor: { afterCreatedAt: string; afterId: string } | null): Promise<PriceVersionPage>;
  /**
   * Lecture administrative ordinaire (aucune écriture ne suit). 10-C.2-R2 :
   * `reauthorize` est revérifié avant chaque requête HTTP ; un client fermé
   * hors portée (gestion du tarif) l'exige.
   */
  inspect(reauthorize?: () => Promise<boolean>): Promise<InspectResult>;
}

/**
 * 10-C.2-R1 — frontière d'effet. Une par appel de mutation.
 *
 * `before(mutates)` rappelle la réautorisation IMMÉDIATEMENT avant un effet
 * (écriture du registre, ou appel Stripe, lecture comprise) : l'appelant
 * lance l'effet dans l'instruction suivante, sans aucune attente entre le
 * contrôle et l'envoi. Un refus lève `ReauthorizationLost` : aucun effet de
 * plus n'est engagé dans cet appel. Le moteur ne met aucune décision d'accès
 * en cache : chaque contrôle est rappelé.
 *
 * `engaged` dit si un effet MUTANT (écriture, création de prix, transfert
 * du pointeur) a déjà été envoyé dans cet appel : le résultat d'un refus est
 * alors « pending / reauthorization_required » (un état intermédiaire
 * durable existe, à reprendre après réauthentification), sinon « denied ».
 */
class ReauthorizationLost extends Error {
  constructor() {
    super("price administration reauthorization lost");
    this.name = "ReauthorizationLost";
  }
}

/** Issue d'un appel fournisseur : jamais une valeur partielle. */
type External<T> = { ok: true; value: T } | { ok: false; error: unknown };

interface EffectBoundary {
  before(mutates: boolean): Promise<void>;
  /**
   * 10-C.2-R2 — appel fournisseur : réautorisation avant la méthode, PUIS
   * avant chaque requête HTTP qu'elle émet (portée de transport, renvoi
   * automatique du SDK compris). Une émission refusée arrête l'opération
   * (`ReauthorizationLost`) : ni erreur fournisseur à interpréter, ni
   * résultat partiel — une recherche interrompue ne prouve aucune absence.
   */
  external<T>(mutates: boolean, call: () => Promise<T>): Promise<External<T>>;
  /** Dernier état connu du changement, rendu avec un « pending ». */
  seen(change: PriceVersion | null | undefined): void;
}

async function withBoundary(
  reauthorize: () => Promise<boolean>,
  run: (boundary: EffectBoundary) => Promise<ManagerResult>,
): Promise<ManagerResult> {
  let engaged = false;
  let last: PriceVersion | null = null;
  const boundary: EffectBoundary = {
    async before(mutates) {
      if (!(await reauthorize())) throw new ReauthorizationLost();
      if (mutates) engaged = true;
    },
    seen(change) {
      if (change) last = change;
    },
    async external(mutates, call) {
      await boundary.before(mutates);
      const scope = transportScope(reauthorize);
      try {
        const value = await runWithTransportAuthorization(scope, call);
        if (scope.denied) throw new ReauthorizationLost();
        return { ok: true, value };
      } catch (error) {
        if (error instanceof ReauthorizationLost || scope.denied) throw new ReauthorizationLost();
        return { ok: false, error };
      }
    },
  };
  try {
    return await run(boundary);
  } catch (error) {
    if (!(error instanceof ReauthorizationLost)) throw error;
    return engaged ? { status: "pending", reason: "reauthorization_required", change: last } : { status: "denied" };
  }
}

export function createPriceManager({ registry, provider, environment, productId, pointerLookupKey }: PriceManagerDeps): PriceManager {
  /** Écriture du registre, précédée de sa propre réautorisation. */
  async function write<T extends { outcome: string }>(b: EffectBoundary, effect: () => Promise<T>): Promise<T> {
    await b.before(true);
    const result = await effect();
    if ("change" in result) b.seen(result.change as PriceVersion);
    return result;
  }

  async function observe(b: EffectBoundary, actor: string, versionId: string, priceId: string): Promise<ManagerResult> {
    const read = await b.external(false, () => provider.retrievePrice({ priceId }));
    if (!read.ok) {
      const error = read.error;
      if (isProviderError(error) && error.kind === "definitive" && (error.code === "resource_missing" || error.httpStatus === 404)) {
        // Le prix n'existe pas (ou plus) : ce n'est pas un prix utilisable.
        // Toute autre erreur (clé refusée, réseau…) ne conclut rien.
        return fromChange(await write(b, () => registry.recordObservation(versionId, actor, {
          price_id: priceId, product_id: "", product_active: false, active: false, type: "", billing_scheme: "",
          currency: "", unit_amount: null, tax_behavior: null, livemode: environment === "live", metadata_version: null,
        })));
      }
      return { status: "pending", reason: "provider_unreachable", change: null };
    }
    return fromChange(await write(b, () => registry.recordObservation(versionId, actor, observationOf(read.value))));
  }

  async function createAtProvider(b: EffectBoundary, actor: string, change: PriceVersion): Promise<ManagerResult> {
    // L'intention est inscrite AVANT l'appel : une interruption laisse un
    // état durable « provider_pending » et la clé d'idempotence de la version.
    const begun = await write(b, () => registry.beginProviderRequest(change.versionId, actor));
    if (begun.outcome === "not_found") return { status: "not_found" };
    if (begun.outcome === "not_needed") return { status: "refused", reason: `state_${begun.state}` };
    if (begun.outcome === "replay_closed") {
      // Fenêtre d'idempotence close : la clé PROPRE à la version tranche
      // (prix actifs ET archivés), jamais une supposition.
      // Deux requêtes HTTP (actifs, archivés) : chacune réautorisée. Une
      // recherche incomplète (erreur, page tronquée) ne conclut RIEN :
      // l'intention durable reste, la reprise autorisée la rejouera.
      const lookup = await b.external(false, () => provider.findPricesByLookupKey(change.stripeLookupKey));
      if (!lookup.ok) return { status: "pending", reason: "provider_unreachable", change: begun.change };
      const found = lookup.value;
      if (found.length === 0) return fromChange(await write(b, () => registry.recordProviderFailure(change.versionId, actor, "absent", "lookup_empty")));
      if (found.length > 1) return fromChange(await write(b, () => registry.recordProviderFailure(change.versionId, actor, "unknown", "lookup_ambiguous")));
      return fromChange(await write(b, () => registry.recordObservation(change.versionId, actor, observationOf(found[0]))));
    }
    const creation = await b.external(true, () => provider.createPrice(priceCreateRequest(begun.change, environment), begun.idempotencyKey));
    if (!creation.ok) {
      const error = creation.error;
      const kind = isProviderError(error) && error.kind === "definitive" ? "definitive" : "unknown";
      const code = isProviderError(error) ? error.code : "unexpected";
      return fromChange(await write(b, () => registry.recordProviderFailure(change.versionId, actor, kind, /^[a-z0-9_]{1,64}$/.test(code) ? code : "provider_error")));
    }
    return fromChange(await write(b, () => registry.recordObservation(change.versionId, actor, observationOf(creation.value))));
  }

  async function synchronizeChange(b: EffectBoundary, actor: string, change: PriceVersion): Promise<ManagerResult> {
    b.seen(change);
    switch (change.state) {
      case "prepared":
        if (change.source === "create") return createAtProvider(b, actor, change);
        return observe(b, actor, change.versionId, change.stripePriceRef!);
      case "provider_pending":
      case "provider_unknown":
        return createAtProvider(b, actor, change);
      case "verified":
        return observe(b, actor, change.versionId, change.stripePriceRef!);
      default:
        return { status: "ok", change, outcome: "unchanged" };
    }
  }

  /** Pointeur relu : `null` si aucun prix désigné, `undefined` si l'issue est inconnue. */
  function pointerOf(read: External<ProviderPrice>): ProviderPrice | null | undefined {
    if (read.ok) return read.value;
    return isProviderError(read.error) && read.error.kind === "definitive" ? null : undefined;
  }

  /** Relecture du pointeur, précédée de sa propre réautorisation (méthode et requête). */
  async function guardedPointer(b: EffectBoundary): Promise<ProviderPrice | null | undefined> {
    return pointerOf(await b.external(false, () => provider.retrievePrice({ lookupKey: pointerLookupKey })));
  }

  async function resume(b: EffectBoundary, actor: string, versionId: string): Promise<ManagerResult> {
    const read = await registry.readChange(versionId);
    if (read === null) return { status: "not_found" };
    const change = read.change;
    b.seen(change);
    if (change.state === "active") return { status: "ok", change, outcome: "already_active" };
    if (change.state !== "activating") return { status: "refused", reason: `state_${change.state}` };
    const transfer = await b.external(true, () => provider.designatePrice(change.stripePriceRef!, pointerLookupKey));
    if (!transfer.ok) {
      if (isProviderError(transfer.error) && transfer.error.kind === "definitive") {
        // Non exécuté : le pointeur n'a pas bougé. Relu pour le prouver, puis
        // retour à « verified » : l'ancien tarif reste celui en vigueur.
        const pointer = await guardedPointer(b);
        if (pointer === undefined) return { status: "pending", reason: "pointer_unknown", change };
        const cancelled = await write(b, () => registry.cancelActivation(versionId, actor, pointer?.id ?? null, "pointer_refused"));
        return cancelled.outcome === "cancelled"
          ? { status: "refused", reason: "pointer_refused" }
          : { status: "pending", reason: "pointer_unknown", change };
      }
      return { status: "pending", reason: "pointer_unknown", change };
    }
    // L'activation n'est inscrite que sur la preuve : le pointeur RELU.
    const pointer = await guardedPointer(b);
    if (pointer === undefined) return { status: "pending", reason: "pointer_unknown", change };
    const completed = await write(b, () => registry.completeActivation(versionId, actor, pointer?.id ?? null));
    if (completed.outcome === "refused" && completed.reason === "pointer_mismatch") return { status: "pending", reason: "pointer_mismatch", change };
    return fromChange(completed);
  }

  return {
    current: () => registry.readActive(),

    async prepare(actor, input, reauthorize) {
      if (!UUID.test(input.requestId) || !["create", "reuse", "adopt"].includes(input.source)) return { status: "refused", reason: "invalid_request" };
      if (input.source !== "adopt" && (!Number.isSafeInteger(input.amountCents) || input.amountCents! < 100 || input.amountCents! > 1_000_000)) {
        return { status: "refused", reason: "invalid_amount" };
      }
      if (input.source === "reuse" && !UUID.test(input.reuseVersionId ?? "")) return { status: "refused", reason: "invalid_request" };
      return withBoundary(reauthorize, async (b) => {
        let amountCents = input.amountCents ?? 0;
        let stripePriceRef: string | null = null;
        if (input.source === "adopt") {
          // Le prix que Stripe désigne aujourd'hui (amorçage ou rapprochement) :
          // lu seulement après une réautorisation.
          const pointer = await guardedPointer(b);
          if (pointer === undefined) return { status: "unavailable", reason: "provider_unreachable" };
          if (pointer === null || pointer.unitAmount === null) return { status: "refused", reason: "pointer_empty" };
          amountCents = pointer.unitAmount;
          stripePriceRef = pointer.id;
        }
        const prepared = await write(b, () => registry.prepare({
          actor,
          requestId: input.requestId,
          source: input.source,
          amountCents,
          productRef: productId,
          stripePriceRef,
          reuseVersionId: input.reuseVersionId ?? null,
        }));
        if (prepared.outcome === "refused") return { status: "refused", reason: prepared.reason };
        return synchronizeChange(b, actor, prepared.change);
      });
    },

    async synchronize(actor, versionId, reauthorize) {
      if (!UUID.test(versionId)) return { status: "refused", reason: "invalid_request" };
      const read = await registry.readChange(versionId);
      if (read === null) return { status: "not_found" };
      return withBoundary(reauthorize, (b) => synchronizeChange(b, actor, read.change));
    },

    async activate(actor, versionId, confirmation, reauthorize) {
      if (!UUID.test(versionId) || !CONFIRMATION.test(confirmation)) return { status: "refused", reason: "invalid_request" };
      const read = await registry.readChange(versionId);
      if (read === null) return { status: "not_found" };
      if (read.change.state === "active") return { status: "ok", change: read.change, outcome: "already_active" };
      return withBoundary(reauthorize, async (b) => {
        b.seen(read.change);
        if (read.change.state === "verified") {
          // Dernière relecture chez Stripe, juste avant la décision.
          const fresh = await observe(b, actor, versionId, read.change.stripePriceRef!);
          if (fresh.status !== "ok" || fresh.change.state !== "verified") return fresh.status === "ok" ? { status: "refused", reason: "verification_failed" } : fresh;
          // L'empreinte ne dépend pas de l'instant de vérification : elle reste valable.
        }
        const begun = await write(b, () => registry.beginActivation(versionId, actor, confirmation));
        if (begun.outcome === "already_active") return { status: "ok", change: begun.change, outcome: "already_active" };
        if (begun.outcome !== "activating") return fromChange(begun);
        return resume(b, actor, versionId);
      });
    },

    resumeActivation: (actor, versionId, reauthorize) =>
      UUID.test(versionId) ? withBoundary(reauthorize, (b) => resume(b, actor, versionId)) : Promise.resolve({ status: "refused", reason: "invalid_request" }),

    async cancelActivation(actor, versionId, reauthorize) {
      if (!UUID.test(versionId)) return { status: "refused", reason: "invalid_request" };
      const read = await registry.readChange(versionId);
      if (read === null) return { status: "not_found" };
      if (read.change.state !== "activating") return { status: "refused", reason: `state_${read.change.state}` };
      const previous = read.change.previousActiveId === null ? null : await registry.readChange(read.change.previousActiveId);
      return withBoundary(reauthorize, async (b) => {
        b.seen(read.change);
        if (previous?.change.stripePriceRef) {
          const back = await b.external(true, () => provider.designatePrice(previous.change.stripePriceRef!, pointerLookupKey));
          if (!back.ok) return { status: "pending", reason: "pointer_unknown", change: read.change };
        }
        const pointer = await guardedPointer(b);
        if (pointer === undefined) return { status: "pending", reason: "pointer_unknown", change: read.change };
        return fromChange(await write(b, () => registry.cancelActivation(versionId, actor, pointer?.id ?? null, "cancelled_by_admin")));
      });
    },

    async abandon(actor, versionId, reason, reauthorize) {
      if (!UUID.test(versionId) || !REASON.test(reason)) return { status: "refused", reason: "invalid_request" };
      return withBoundary(reauthorize, async (b) => fromChange(await write(b, () => registry.abandon(versionId, actor, reason))));
    },

    status: (versionId) => (UUID.test(versionId) ? registry.readChange(versionId) : Promise.resolve(null)),

    history: (limit, cursor) => registry.listVersions(Math.max(1, Math.min(50, Math.trunc(limit) || 20)), cursor),

    async inspect(reauthorize) {
      const active = await registry.readActive();
      // Lecture ordinaire : chaque requête HTTP revérifie l'autorisation de lecture.
      const scope = transportScope(reauthorize ?? (async () => false));
      let read: External<ProviderPrice>;
      try {
        read = { ok: true, value: await (reauthorize
          ? runWithTransportAuthorization(scope, () => provider.retrievePrice({ lookupKey: pointerLookupKey }))
          : provider.retrievePrice({ lookupKey: pointerLookupKey })) };
      } catch (error) {
        read = { ok: false, error };
      }
      if (scope.denied) return { status: "unavailable", reason: "reauthorization_required" };
      const pointer = pointerOf(read);
      if (pointer === undefined) return { status: "unavailable", reason: "provider_unreachable" };
      const seen = pointer === null ? null : { priceId: pointer.id, amountCents: pointer.unitAmount };
      if (active === null) return { status: "no_active_price", pointer: seen };
      const issues = pointer === null ? ["pointer_empty"] : pointerNonConformities(pointer, active, productId, environment);
      return issues.length === 0 && seen !== null ? { status: "coherent", active, pointer: seen } : { status: "divergent", active, pointer: seen, issues };
    },
  };
}

/**
 * Le prix désigné par le pointeur correspond-il EXACTEMENT au tarif
 * applicable ? Codes stables, sans valeur. Utilisé par le parcours de
 * paiement avant toute commande, et par l'inspection administrative.
 */
export function pointerNonConformities(
  price: ProviderPrice,
  expected: { stripePriceRef: string | null; amountCents: number; stripeProductRef: string | null },
  productId: string,
  environment: CommerceEnvironment,
): string[] {
  const issues: string[] = [];
  if (price.id !== expected.stripePriceRef) issues.push("price_id");
  if (!price.active) issues.push("price_inactive");
  if (!price.productActive) issues.push("product_inactive");
  if (price.productId !== productId || price.productId !== expected.stripeProductRef) issues.push("product");
  if (price.type !== "one_time") issues.push("not_one_time");
  if (price.billingScheme !== "per_unit") issues.push("billing_scheme");
  if (price.currency !== "eur") issues.push("currency");
  if (price.unitAmount !== expected.amountCents) issues.push("amount");
  if (price.taxBehavior !== "inclusive") issues.push("tax_behavior");
  if (price.livemode !== (environment === "live")) issues.push("livemode");
  return issues;
}
