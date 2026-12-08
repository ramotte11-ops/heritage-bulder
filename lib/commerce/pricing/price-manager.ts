import type { CommerceEnvironment } from "@/lib/commerce/stripe/normalize";
import { isProviderError, type PaymentProvider, type PriceCreateRequest, type ProviderPrice } from "@/lib/commerce/stripe/provider";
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
  inspect(): Promise<InspectResult>;
}

export function createPriceManager({ registry, provider, environment, productId, pointerLookupKey }: PriceManagerDeps): PriceManager {
  async function observe(actor: string, versionId: string, priceId: string): Promise<ManagerResult> {
    let price: ProviderPrice;
    try {
      price = await provider.retrievePrice({ priceId });
    } catch (error) {
      if (isProviderError(error) && error.kind === "definitive" && (error.code === "resource_missing" || error.httpStatus === 404)) {
        // Le prix n'existe pas (ou plus) : ce n'est pas un prix utilisable.
        // Toute autre erreur (clé refusée, réseau…) ne conclut rien.
        return fromChange(await registry.recordObservation(versionId, actor, {
          price_id: priceId, product_id: "", product_active: false, active: false, type: "", billing_scheme: "",
          currency: "", unit_amount: null, tax_behavior: null, livemode: environment === "live", metadata_version: null,
        }));
      }
      return { status: "pending", reason: "provider_unreachable", change: null };
    }
    return fromChange(await registry.recordObservation(versionId, actor, observationOf(price)));
  }

  async function createAtProvider(actor: string, change: PriceVersion): Promise<ManagerResult> {
    const begun = await registry.beginProviderRequest(change.versionId, actor);
    if (begun.outcome === "not_found") return { status: "not_found" };
    if (begun.outcome === "not_needed") return { status: "refused", reason: `state_${begun.state}` };
    if (begun.outcome === "replay_closed") {
      // Fenêtre d'idempotence close : la clé PROPRE à la version tranche
      // (prix actifs ET archivés), jamais une supposition.
      let found: readonly ProviderPrice[];
      try {
        found = await provider.findPricesByLookupKey(change.stripeLookupKey);
      } catch {
        return { status: "pending", reason: "provider_unreachable", change: begun.change };
      }
      if (found.length === 0) return fromChange(await registry.recordProviderFailure(change.versionId, actor, "absent", "lookup_empty"));
      if (found.length > 1) return fromChange(await registry.recordProviderFailure(change.versionId, actor, "unknown", "lookup_ambiguous"));
      return fromChange(await registry.recordObservation(change.versionId, actor, observationOf(found[0])));
    }
    let created: ProviderPrice;
    try {
      created = await provider.createPrice(priceCreateRequest(begun.change, environment), begun.idempotencyKey);
    } catch (error) {
      const kind = isProviderError(error) && error.kind === "definitive" ? "definitive" : "unknown";
      const code = isProviderError(error) ? error.code : "unexpected";
      return fromChange(await registry.recordProviderFailure(change.versionId, actor, kind, /^[a-z0-9_]{1,64}$/.test(code) ? code : "provider_error"));
    }
    return fromChange(await registry.recordObservation(change.versionId, actor, observationOf(created)));
  }

  async function synchronizeChange(actor: string, change: PriceVersion): Promise<ManagerResult> {
    switch (change.state) {
      case "prepared":
        if (change.source === "create") return createAtProvider(actor, change);
        return observe(actor, change.versionId, change.stripePriceRef!);
      case "provider_pending":
      case "provider_unknown":
        return createAtProvider(actor, change);
      case "verified":
        return observe(actor, change.versionId, change.stripePriceRef!);
      default:
        return { status: "ok", change, outcome: "unchanged" };
    }
  }

  async function readPointer(): Promise<ProviderPrice | null> {
    try {
      return await provider.retrievePrice({ lookupKey: pointerLookupKey });
    } catch (error) {
      if (isProviderError(error) && error.kind === "definitive") return null;
      throw error;
    }
  }

  async function resume(actor: string, versionId: string, reauthorize: () => Promise<boolean>): Promise<ManagerResult> {
    const read = await registry.readChange(versionId);
    if (read === null) return { status: "not_found" };
    const change = read.change;
    if (change.state === "active") return { status: "ok", change, outcome: "already_active" };
    if (change.state !== "activating") return { status: "refused", reason: `state_${change.state}` };
    if (!(await reauthorize())) return { status: "denied" };
    try {
      await provider.designatePrice(change.stripePriceRef!, pointerLookupKey);
    } catch (error) {
      if (isProviderError(error) && error.kind === "definitive") {
        // Non exécuté : le pointeur n'a pas bougé. Relu pour le prouver, puis
        // retour à « verified » : l'ancien tarif reste celui en vigueur.
        let pointer: ProviderPrice | null;
        try {
          pointer = await readPointer();
        } catch {
          return { status: "pending", reason: "pointer_unknown", change };
        }
        const cancelled = await registry.cancelActivation(versionId, actor, pointer?.id ?? null, "pointer_refused");
        return cancelled.outcome === "cancelled"
          ? { status: "refused", reason: "pointer_refused" }
          : { status: "pending", reason: "pointer_unknown", change };
      }
      return { status: "pending", reason: "pointer_unknown", change };
    }
    let pointer: ProviderPrice | null;
    try {
      pointer = await readPointer();
    } catch {
      return { status: "pending", reason: "pointer_unknown", change };
    }
    if (!(await reauthorize())) return { status: "denied" };
    const completed = await registry.completeActivation(versionId, actor, pointer?.id ?? null);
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
      let amountCents = input.amountCents ?? 0;
      let stripePriceRef: string | null = null;
      if (input.source === "adopt") {
        // Le prix que Stripe désigne aujourd'hui (amorçage ou rapprochement).
        let pointer: ProviderPrice | null;
        try {
          pointer = await readPointer();
        } catch {
          return { status: "unavailable", reason: "provider_unreachable" };
        }
        if (pointer === null || pointer.unitAmount === null) return { status: "refused", reason: "pointer_empty" };
        amountCents = pointer.unitAmount;
        stripePriceRef = pointer.id;
      }
      if (!(await reauthorize())) return { status: "denied" };
      const prepared = await registry.prepare({
        actor,
        requestId: input.requestId,
        source: input.source,
        amountCents,
        productRef: productId,
        stripePriceRef,
        reuseVersionId: input.reuseVersionId ?? null,
      });
      if (prepared.outcome === "refused") return { status: "refused", reason: prepared.reason };
      return synchronizeChange(actor, prepared.change);
    },

    async synchronize(actor, versionId, reauthorize) {
      if (!UUID.test(versionId)) return { status: "refused", reason: "invalid_request" };
      const read = await registry.readChange(versionId);
      if (read === null) return { status: "not_found" };
      if (!(await reauthorize())) return { status: "denied" };
      return synchronizeChange(actor, read.change);
    },

    async activate(actor, versionId, confirmation, reauthorize) {
      if (!UUID.test(versionId) || !CONFIRMATION.test(confirmation)) return { status: "refused", reason: "invalid_request" };
      const read = await registry.readChange(versionId);
      if (read === null) return { status: "not_found" };
      if (read.change.state === "active") return { status: "ok", change: read.change, outcome: "already_active" };
      if (read.change.state === "verified") {
        // Dernière relecture chez Stripe, juste avant la décision.
        if (!(await reauthorize())) return { status: "denied" };
        const fresh = await observe(actor, versionId, read.change.stripePriceRef!);
        if (fresh.status !== "ok" || fresh.change.state !== "verified") return fresh.status === "ok" ? { status: "refused", reason: "verification_failed" } : fresh;
        // L'empreinte ne dépend pas de l'instant de vérification : elle reste valable.
      }
      if (!(await reauthorize())) return { status: "denied" };
      const begun = await registry.beginActivation(versionId, actor, confirmation);
      if (begun.outcome === "already_active") return { status: "ok", change: begun.change, outcome: "already_active" };
      if (begun.outcome !== "activating") return fromChange(begun);
      return resume(actor, versionId, reauthorize);
    },

    resumeActivation: (actor, versionId, reauthorize) =>
      UUID.test(versionId) ? resume(actor, versionId, reauthorize) : Promise.resolve({ status: "refused", reason: "invalid_request" }),

    async cancelActivation(actor, versionId, reauthorize) {
      if (!UUID.test(versionId)) return { status: "refused", reason: "invalid_request" };
      const read = await registry.readChange(versionId);
      if (read === null) return { status: "not_found" };
      if (read.change.state !== "activating") return { status: "refused", reason: `state_${read.change.state}` };
      if (!(await reauthorize())) return { status: "denied" };
      const previous = read.change.previousActiveId === null ? null : await registry.readChange(read.change.previousActiveId);
      try {
        if (previous?.change.stripePriceRef) await provider.designatePrice(previous.change.stripePriceRef, pointerLookupKey);
      } catch {
        return { status: "pending", reason: "pointer_unknown", change: read.change };
      }
      let pointer: ProviderPrice | null;
      try {
        pointer = await readPointer();
      } catch {
        return { status: "pending", reason: "pointer_unknown", change: read.change };
      }
      return fromChange(await registry.cancelActivation(versionId, actor, pointer?.id ?? null, "cancelled_by_admin"));
    },

    async abandon(actor, versionId, reason, reauthorize) {
      if (!UUID.test(versionId) || !REASON.test(reason)) return { status: "refused", reason: "invalid_request" };
      if (!(await reauthorize())) return { status: "denied" };
      return fromChange(await registry.abandon(versionId, actor, reason));
    },

    status: (versionId) => (UUID.test(versionId) ? registry.readChange(versionId) : Promise.resolve(null)),

    history: (limit, cursor) => registry.listVersions(Math.max(1, Math.min(50, Math.trunc(limit) || 20)), cursor),

    async inspect() {
      const active = await registry.readActive();
      let pointer: ProviderPrice | null;
      try {
        pointer = await readPointer();
      } catch {
        return { status: "unavailable", reason: "provider_unreachable" };
      }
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
