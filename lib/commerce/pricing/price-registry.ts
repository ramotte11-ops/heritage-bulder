import type { CommerceEnvironment } from "@/lib/commerce/stripe/normalize";

/**
 * SERVER ONLY. Chef 10, 10-C.2 — accès au registre tarifaire versionné
 * (supabase/migrations/20261213090000_chef10_c2_price_registry.sql),
 * UNIQUEMENT par ses fonctions SQL, avec le client service_role.
 *
 * Aucune règle tarifaire n'est réécrite ici : unicité de la version active,
 * transitions permises, conformité d'un prix relu chez Stripe, empreinte de
 * confirmation, comparaison atomique avec le tarif remplacé, historique et
 * audit appartiennent à la base. Chaque appel est sa propre transaction :
 * aucun appel Stripe n'a jamais lieu sous un verrou.
 */

export type PriceVersionState =
  | "prepared"
  | "provider_pending"
  | "provider_unknown"
  | "verified"
  | "activating"
  | "active"
  | "retired"
  | "failed"
  | "abandoned";

export type PriceVersionSource = "create" | "reuse" | "adopt";

export interface PriceVersion {
  versionId: string;
  versionKey: string;
  amountCents: number;
  currency: "eur";
  taxBehavior: "inclusive";
  state: PriceVersionState;
  source: PriceVersionSource;
  reusesVersionId: string | null;
  stripeProductRef: string;
  stripePriceRef: string | null;
  stripeLookupKey: string;
  previousActiveId: string | null;
  previousAmountCents: number | null;
  createdAt: string;
  createdBy: string;
  providerAttempts: number;
  providerReplayDeadline: string | null;
  verifiedAt: string | null;
  failureCode: string | null;
  activationRequestedAt: string | null;
  activatedAt: string | null;
  activatedBy: string | null;
  retiredAt: string | null;
  supersededBy: string | null;
  closedAt: string | null;
  closedBy: string | null;
  /** Empreinte à renvoyer pour confirmer (seulement à l'état « verified »). */
  confirmation: string | null;
}

export interface ActivePrice {
  versionId: string;
  versionKey: string;
  amountCents: number;
  currency: "eur";
  taxBehavior: "inclusive";
  stripePriceRef: string;
  stripeProductRef: string;
  activatedAt: string;
}

export interface AppliedQuote {
  /** `order` : session déjà engagée (son instantané) ; `registry` : tarif en vigueur. */
  source: "order" | "registry";
  version: string;
  amountCents: number;
  currency: string;
  taxBehavior: string;
  stripePriceRef: string | null;
  stripeProductRef: string | null;
}

export interface FamilyQuote {
  applicable: AppliedQuote | null;
  lastAttempt: { version: string; amountCents: number; currency: string } | null;
}

export type PriceNextStep =
  | "create_at_provider"
  | "verify_at_provider"
  | "confirm_provider_result"
  | "reconcile_provider"
  | "confirm_activation"
  | "verify_again"
  | "resume_activation"
  | "none";

export interface PriceTransition {
  fromState: string | null;
  toState: string;
  actorKind: "admin" | "system";
  actorId: string | null;
  reason: string;
  facts: Record<string, unknown>;
  at: string;
}

export interface PriceChangeRead {
  change: PriceVersion;
  nextStep: PriceNextStep;
  history: PriceTransition[];
  historyTotal: number;
}

/** Faits relus chez Stripe, sous la forme attendue par la base. */
export interface PriceObservation {
  price_id: string;
  product_id: string;
  product_active: boolean;
  active: boolean;
  type: string;
  billing_scheme: string;
  currency: string;
  unit_amount: number | null;
  tax_behavior: string | null;
  livemode: boolean;
  metadata_version: string | null;
}

export type Outcome<T extends string, Extra = object> = { outcome: T } & Extra;

export type PrepareResult =
  | Outcome<"prepared" | "existing", { change: PriceVersion }>
  | Outcome<"refused", { reason: string }>;

export type ProviderRequestResult =
  | Outcome<"request" | "replay", { idempotencyKey: string; change: PriceVersion }>
  | Outcome<"replay_closed", { change: PriceVersion }>
  | Outcome<"not_needed", { state: string }>
  | Outcome<"not_found">;

export type ChangeResult =
  | Outcome<"verified" | "failed" | "unknown" | "activated" | "already_active" | "cancelled" | "abandoned" | "already_abandoned", { change: PriceVersion; issues?: string[] }>
  | Outcome<"activating", { change: PriceVersion; stripePriceRef: string; previousStripePriceRef: string | null }>
  | Outcome<"refused", { reason: string; state?: string }>
  | Outcome<"not_applicable", { state: string }>
  | Outcome<"not_found">;

export interface PriceVersionPage {
  items: PriceVersion[];
  nextCursor: { afterCreatedAt: string; afterId: string } | null;
}

export interface PriceRegistry {
  readActive(): Promise<ActivePrice | null>;
  /** `null` : hommage inexistant ou d'une autre famille (réponse unique). */
  readFamilyQuote(ownerId: string, memorialId: string): Promise<FamilyQuote | null>;
  prepare(input: {
    actor: string;
    requestId: string;
    source: PriceVersionSource;
    amountCents: number;
    productRef: string;
    stripePriceRef?: string | null;
    reuseVersionId?: string | null;
  }): Promise<PrepareResult>;
  beginProviderRequest(versionId: string, actor: string): Promise<ProviderRequestResult>;
  recordProviderFailure(versionId: string, actor: string, kind: "definitive" | "unknown" | "absent", code: string): Promise<ChangeResult>;
  recordObservation(versionId: string, actor: string, observed: PriceObservation): Promise<ChangeResult>;
  beginActivation(versionId: string, actor: string, confirmation: string): Promise<ChangeResult>;
  completeActivation(versionId: string, actor: string, pointerPriceRef: string | null): Promise<ChangeResult>;
  cancelActivation(versionId: string, actor: string, pointerPriceRef: string | null, reason: string): Promise<ChangeResult>;
  abandon(versionId: string, actor: string, reason: string): Promise<ChangeResult>;
  readChange(versionId: string): Promise<PriceChangeRead | null>;
  listVersions(limit: number, cursor: { afterCreatedAt: string; afterId: string } | null): Promise<PriceVersionPage>;
}

/** Erreur de la base, sans détail : `invalid` (22023), `environment` (HC403), `unavailable`. */
export class PriceRegistryError extends Error {
  readonly code: "invalid" | "environment" | "unavailable";
  constructor(code: "invalid" | "environment" | "unavailable", operation: string) {
    super(`price registry ${operation} failed: ${code}`);
    this.name = "PriceRegistryError";
    this.code = code;
  }
}

/** Le minimum d'un client Supabase dont ce module a besoin (service_role). */
export interface PriceRpcClient {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string } | null }>;
}

type Json = Record<string, unknown>;
const str = (value: unknown): string | null => (typeof value === "string" ? value : null);
const num = (value: unknown): number | null => (typeof value === "number" && Number.isSafeInteger(value) ? value : null);
const obj = (value: unknown): Json => (value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {});

export function parsePriceVersion(raw: unknown): PriceVersion {
  const r = obj(raw);
  return {
    versionId: String(r.version_id),
    versionKey: String(r.version_key),
    amountCents: num(r.amount_cents) ?? 0,
    currency: "eur",
    taxBehavior: "inclusive",
    state: String(r.state) as PriceVersionState,
    source: String(r.source) as PriceVersionSource,
    reusesVersionId: str(r.reuses_version_id),
    stripeProductRef: String(r.stripe_product_ref),
    stripePriceRef: str(r.stripe_price_ref),
    stripeLookupKey: String(r.stripe_lookup_key),
    previousActiveId: str(r.previous_active_id),
    previousAmountCents: num(r.previous_amount_cents),
    createdAt: String(r.created_at),
    createdBy: String(r.created_by),
    providerAttempts: num(r.provider_attempts) ?? 0,
    providerReplayDeadline: str(r.provider_replay_deadline),
    verifiedAt: str(r.verified_at),
    failureCode: str(r.failure_code),
    activationRequestedAt: str(r.activation_requested_at),
    activatedAt: str(r.activated_at),
    activatedBy: str(r.activated_by),
    retiredAt: str(r.retired_at),
    supersededBy: str(r.superseded_by),
    closedAt: str(r.closed_at),
    closedBy: str(r.closed_by),
    confirmation: str(r.confirmation),
  };
}

function changeResult(r: Json): ChangeResult {
  const outcome = String(r.outcome);
  switch (outcome) {
    case "not_found":
      return { outcome };
    case "refused":
      return { outcome, reason: str(r.reason) ?? "refused", ...(str(r.state) ? { state: str(r.state)! } : {}) };
    case "not_applicable":
      return { outcome, state: str(r.state) ?? "unknown" };
    case "activating":
      return { outcome, change: parsePriceVersion(r.change), stripePriceRef: String(r.stripe_price_ref), previousStripePriceRef: str(r.previous_stripe_price_ref) };
    case "verified":
    case "failed":
    case "unknown":
    case "activated":
    case "already_active":
    case "cancelled":
    case "abandoned":
    case "already_abandoned":
      return { outcome, change: parsePriceVersion(r.change), ...(Array.isArray(r.issues) ? { issues: r.issues.map(String) } : {}) };
    default:
      throw new PriceRegistryError("unavailable", "unexpected_outcome");
  }
}

/** Réponse de `read_commerce_family_quote_v1` ; `null` si l'hommage n'est pas celui de cette famille. */
export function parseFamilyQuote(raw: unknown): FamilyQuote | null {
  const r = obj(raw);
  if (r.outcome !== "quote") return null;
  const a = r.applicable === null || r.applicable === undefined ? null : obj(r.applicable);
  const l = r.last_attempt === null || r.last_attempt === undefined ? null : obj(r.last_attempt);
  return {
    applicable:
      a === null
        ? null
        : {
            source: a.source === "order" ? "order" : "registry",
            version: String(a.version),
            amountCents: num(a.amount_cents) ?? 0,
            currency: String(a.currency),
            taxBehavior: String(a.tax_behavior),
            stripePriceRef: str(a.stripe_price_ref),
            stripeProductRef: str(a.stripe_product_ref),
          },
    lastAttempt: l === null ? null : { version: String(l.version), amountCents: num(l.amount_cents) ?? 0, currency: String(l.currency) },
  };
}

export function createSupabasePriceRegistry(client: PriceRpcClient, environment: CommerceEnvironment): PriceRegistry {
  async function call(name: string, args: Json): Promise<Json> {
    const { data, error } = await client.rpc(name, { p_environment: environment, ...args });
    if (error) {
      const code = error.code === "22023" ? "invalid" : error.code === "HC403" ? "environment" : "unavailable";
      throw new PriceRegistryError(code, name);
    }
    return obj(data);
  }

  return {
    async readActive() {
      const r = await call("read_commerce_active_price_v1", {});
      if (r.outcome !== "active") return null;
      return {
        versionId: String(r.version_id),
        versionKey: String(r.version_key),
        amountCents: num(r.amount_cents) ?? 0,
        currency: "eur",
        taxBehavior: "inclusive",
        stripePriceRef: String(r.stripe_price_ref),
        stripeProductRef: String(r.stripe_product_ref),
        activatedAt: String(r.activated_at),
      };
    },
    async readFamilyQuote(ownerId, memorialId) {
      return parseFamilyQuote(await call("read_commerce_family_quote_v1", { p_owner_id: ownerId, p_memorial_id: memorialId }));
    },
    async prepare(input) {
      const r = await call("prepare_commerce_price_change_v1", {
        p_actor: input.actor,
        p_request_id: input.requestId,
        p_source: input.source,
        p_amount_cents: input.amountCents,
        p_currency: "eur",
        p_product_ref: input.productRef,
        p_stripe_price_ref: input.stripePriceRef ?? null,
        p_reuse_version_id: input.reuseVersionId ?? null,
      });
      if (r.outcome === "prepared" || r.outcome === "existing") return { outcome: r.outcome, change: parsePriceVersion(r.change) };
      return { outcome: "refused", reason: str(r.reason) ?? "refused" };
    },
    async beginProviderRequest(versionId, actor) {
      const r = await call("begin_commerce_price_provider_request_v1", { p_version_id: versionId, p_actor: actor });
      if (r.outcome === "request" || r.outcome === "replay") return { outcome: r.outcome, idempotencyKey: String(r.idempotency_key), change: parsePriceVersion(r.change) };
      if (r.outcome === "replay_closed") return { outcome: "replay_closed", change: parsePriceVersion(r.change) };
      if (r.outcome === "not_needed") return { outcome: "not_needed", state: str(r.state) ?? "unknown" };
      return { outcome: "not_found" };
    },
    async recordProviderFailure(versionId, actor, kind, code) {
      return changeResult(await call("record_commerce_price_provider_failure_v1", { p_version_id: versionId, p_actor: actor, p_kind: kind, p_code: code }));
    },
    async recordObservation(versionId, actor, observed) {
      return changeResult(await call("record_commerce_price_observation_v1", { p_version_id: versionId, p_actor: actor, p_observed: observed }));
    },
    async beginActivation(versionId, actor, confirmation) {
      return changeResult(await call("begin_commerce_price_activation_v1", { p_version_id: versionId, p_actor: actor, p_confirmation: confirmation }));
    },
    async completeActivation(versionId, actor, pointerPriceRef) {
      return changeResult(await call("complete_commerce_price_activation_v1", { p_version_id: versionId, p_actor: actor, p_pointer_price_ref: pointerPriceRef }));
    },
    async cancelActivation(versionId, actor, pointerPriceRef, reason) {
      return changeResult(await call("cancel_commerce_price_activation_v1", { p_version_id: versionId, p_actor: actor, p_pointer_price_ref: pointerPriceRef, p_reason: reason }));
    },
    async abandon(versionId, actor, reason) {
      return changeResult(await call("abandon_commerce_price_change_v1", { p_version_id: versionId, p_actor: actor, p_reason: reason }));
    },
    async readChange(versionId) {
      const r = await call("read_commerce_price_change_v1", { p_version_id: versionId });
      if (r.outcome !== "found") return null;
      return {
        change: parsePriceVersion(r.change),
        nextStep: String(r.next_step) as PriceNextStep,
        history: (Array.isArray(r.history) ? r.history : []).map((raw) => {
          const t = obj(raw);
          return {
            fromState: str(t.from_state),
            toState: String(t.to_state),
            actorKind: t.actor_kind === "admin" ? "admin" : "system",
            actorId: str(t.actor_id),
            reason: String(t.reason),
            facts: obj(t.facts),
            at: String(t.at),
          };
        }),
        historyTotal: num(r.history_total) ?? 0,
      };
    },
    async listVersions(limit, cursor) {
      const r = await call("list_commerce_price_versions_v1", {
        p_limit: limit,
        p_after_created_at: cursor?.afterCreatedAt ?? null,
        p_after_id: cursor?.afterId ?? null,
      });
      const next = r.next_cursor === null || r.next_cursor === undefined ? null : obj(r.next_cursor);
      return {
        items: (Array.isArray(r.items) ? r.items : []).map(parsePriceVersion),
        nextCursor: next === null ? null : { afterCreatedAt: String(next.after_created_at), afterId: String(next.after_id) },
      };
    },
  };
}
