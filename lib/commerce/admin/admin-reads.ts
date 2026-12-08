import type { CommerceEnvironment } from "@/lib/commerce/stripe/normalize";

/**
 * SERVER ONLY. Chef 10, 10-C.1-K — fondations serveur des lectures
 * d'administration du commerce, pour le Chef 12. AUCUNE interface, aucune
 * écriture, aucun appel Stripe, aucun second moteur : chaque méthode
 * valide ses paramètres puis appelle UNE fonction SQL en lecture seule
 * (migration 20261212090000), exécutable par service_role seul.
 *
 * service_role n'est PAS une autorisation métier. Avant toute méthode, le
 * serveur du Chef 12 doit avoir établi lui-même : identité administrateur,
 * MFA, session valide et non révoquée, capacité « commerce.read ». Il le
 * matérialise par un `CommerceAdminContext` ; sans lui, ou sans la
 * capacité, la réponse est `denied` (refus par défaut), avant toute base.
 *
 * L'environnement n'est JAMAIS fourni par le navigateur : il vient de la
 * configuration serveur (`HERITAGE_COMMERCE_ENVIRONMENT`), et la base
 * refuse tout environnement différent du sien.
 *
 * Pendant une restauration non libérée (Chef 11), rien n'est lu
 * (`recovery_locked`). Une erreur de base ne renvoie jamais son message.
 */

export const COMMERCE_READ_CAPABILITY = "commerce.read";

/** Établi par le serveur du Chef 12 APRÈS vérification de l'identité, de la MFA et de la session. */
export interface CommerceAdminContext {
  readonly adminAuthUserId: string;
  readonly capabilities: readonly string[];
}

export type AdminReadResult<T> =
  | { status: "ok"; data: T }
  | { status: "not_found" }
  | { status: "denied" }
  | { status: "recovery_locked" }
  | { status: "invalid"; field: string }
  | { status: "unavailable" };

export interface AdminPeriod {
  /** ISO 8601 avec fuseau ; début inclus. */
  from: string;
  /** ISO 8601 avec fuseau ; fin exclue ; au plus 8784 h après `from`. */
  to: string;
}

export interface AdminPage {
  /** 1 à 100, défaut 50. */
  limit?: number;
  /** Curseur rendu par la page précédente (`next_cursor`), tel quel. */
  cursor?: { after: string; afterId: string } | null;
}

export type OrderPaymentState = "creating" | "unknown" | "open" | "processing" | "paid" | "no_charge" | "failed" | "expired" | "create_failed";
export type OrderGrantState = "pending" | "granted" | "held" | "refused_deleted" | "refused_duplicate" | "refused_mismatch" | "not_applicable";
export type OrderFinancialState = "none" | "collected" | "partially_refunded" | "refunded" | "disputed" | "dispute_lost";
export type PaymentRole = "primary" | "excess" | "orphan";
export type PaymentFinancialState = Exclude<OrderFinancialState, "none">;
export type PaymentReconciliation = "attached" | "reconciled" | "orphan_unreconciled";
export type IncidentPriority = "P1" | "P2" | "P3";
export type IncidentStateFilter = "open" | "awaiting_po" | "resolved" | "dismissed" | "active";
export const INCIDENT_TYPES = [
  "deleted_memorial_payment", "duplicate_payment", "payment_mismatch", "unauthorized_discount",
  "no_payment_required", "upgrade_refused", "late_payment_correction", "session_conflict",
  "orphan_session", "creation_unresolved", "event_unprocessable", "dispute_opened",
  "refund_recorded", "financial_mismatch", "excess_payment", "financial_incompatibility",
] as const;
export type IncidentType = (typeof INCIDENT_TYPES)[number];

export interface OrderListQuery extends AdminPeriod, AdminPage {
  paymentState?: OrderPaymentState;
  grantState?: OrderGrantState;
  financialState?: OrderFinancialState;
  hasOpenIncident?: boolean;
  /** Identifiant exact : uuid de commande, CMD-…, cs_test_/cs_live_…, pi_…. */
  search?: string;
}

export interface PaymentListQuery extends AdminPeriod, AdminPage {
  role?: PaymentRole;
  financialState?: PaymentFinancialState;
  /** Code ISO en minuscules (eur, usd…). */
  currency?: string;
  reconciliation?: PaymentReconciliation;
  /** Identifiant exact : uuid (encaissement ou commande), PAY-…, CMD-…, pi_…. */
  search?: string;
}

export interface IncidentListQuery extends AdminPeriod, AdminPage {
  incidentType?: IncidentType;
  priority?: IncidentPriority;
  state?: IncidentStateFilter;
  /** Identifiant exact : uuid (incident, commande, encaissement), INC-…, CMD-…, PAY-…. */
  search?: string;
}

/** Réponses SQL, transmises telles quelles (format documenté dans docs/commerce-stripe-lectures-admin-10c1k.md). */
export type AdminJson = Record<string, unknown>;

export interface AdminCurrentPrice {
  /** 10-C.2 — source unique : la version ACTIVE du registre tarifaire (vérifiée contre Stripe avant chaque session). */
  source: "price_registry";
  /** Version du registre (`pv:<uuid>`), celle qu'enregistrent les commandes. Aucun identifiant Stripe. */
  version: string;
  amountMinor: number;
  activatedAt: string;
  currency: "EUR";
  taxIncluded: true;
  payment: "one_time";
}

export interface CommerceAdminReads {
  summary(ctx: CommerceAdminContext | null, period: AdminPeriod): Promise<AdminReadResult<AdminJson>>;
  listOrders(ctx: CommerceAdminContext | null, query: OrderListQuery): Promise<AdminReadResult<AdminJson>>;
  listPayments(ctx: CommerceAdminContext | null, query: PaymentListQuery): Promise<AdminReadResult<AdminJson>>;
  listIncidents(ctx: CommerceAdminContext | null, query: IncidentListQuery): Promise<AdminReadResult<AdminJson>>;
  orderSheet(ctx: CommerceAdminContext | null, orderId: string): Promise<AdminReadResult<AdminJson>>;
  priceSnapshots(ctx: CommerceAdminContext | null): Promise<AdminReadResult<AdminJson>>;
  /** Prix courant selon le registre tarifaire (10-C.2), sans identifiant Stripe ni appel Stripe. */
  currentPrice(ctx: CommerceAdminContext | null): Promise<AdminReadResult<AdminCurrentPrice> | { status: "not_configured" }>;
}

/** Le minimum d'un client Supabase dont ce module a besoin (service_role). */
export interface AdminRpcClient {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string } | null }>;
}

export interface CommerceAdminReadsDeps {
  client: AdminRpcClient;
  environment: CommerceEnvironment;
  trafficAllowed: () => boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PERIOD_MS = 8784 * 3_600_000;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;
const SEARCH = {
  orders: /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|CMD-[0-9a-f]{12}|cs_(test|live)_[A-Za-z0-9]{1,255}|pi_[A-Za-z0-9]{1,255})$/i,
  payments: /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|PAY-[0-9a-f]{12}|CMD-[0-9a-f]{12}|pi_[A-Za-z0-9]{1,255})$/i,
  incidents: /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|INC-[0-9a-f]{12}|CMD-[0-9a-f]{12}|PAY-[0-9a-f]{12})$/i,
};
const ENUMS = {
  paymentState: ["creating", "unknown", "open", "processing", "paid", "no_charge", "failed", "expired", "create_failed"],
  grantState: ["pending", "granted", "held", "refused_deleted", "refused_duplicate", "refused_mismatch", "not_applicable"],
  financialState: ["none", "collected", "partially_refunded", "refunded", "disputed", "dispute_lost"],
  paymentFinancialState: ["collected", "partially_refunded", "refunded", "disputed", "dispute_lost"],
  role: ["primary", "excess", "orphan"],
  reconciliation: ["attached", "reconciled", "orphan_unreconciled"],
  priority: ["P1", "P2", "P3"],
  state: ["open", "awaiting_po", "resolved", "dismissed", "active"],
  incidentType: INCIDENT_TYPES as readonly string[],
} as const;

class Invalid extends Error {
  constructor(readonly field: string) {
    super(field);
  }
}

function authorized(ctx: CommerceAdminContext | null): boolean {
  return ctx !== null && typeof ctx === "object" && typeof ctx.adminAuthUserId === "string" && UUID.test(ctx.adminAuthUserId)
    && Array.isArray(ctx.capabilities) && ctx.capabilities.includes(COMMERCE_READ_CAPABILITY);
}

function period(p: AdminPeriod): Record<string, unknown> {
  if (typeof p?.from !== "string" || typeof p?.to !== "string" || !ISO.test(p.from) || !ISO.test(p.to)) throw new Invalid("period");
  const from = Date.parse(p.from);
  const to = Date.parse(p.to);
  if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to) throw new Invalid("period");
  if (to - from > MAX_PERIOD_MS) throw new Invalid("period_too_long");
  return { p_from: p.from, p_to: p.to };
}

function page(p: AdminPage, afterName: string): Record<string, unknown> {
  const limit = p.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Invalid("limit");
  if (p.cursor == null) return { p_limit: limit };
  const { after, afterId } = p.cursor;
  if (typeof after !== "string" || !Number.isFinite(Date.parse(after)) || typeof afterId !== "string" || !UUID.test(afterId)) throw new Invalid("cursor");
  return { p_limit: limit, [afterName]: after, p_after_id: afterId };
}

function oneOf(field: string, value: unknown, allowed: readonly string[]): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !allowed.includes(value)) throw new Invalid(field);
  return value;
}

function search(value: unknown, pattern: RegExp): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !pattern.test(value.trim())) throw new Invalid("search");
  return value.trim();
}

function defined(args: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined));
}

export function createCommerceAdminReads({ client, environment, trafficAllowed }: CommerceAdminReadsDeps): CommerceAdminReads {
  async function call(ctx: CommerceAdminContext | null, name: string, build: () => Record<string, unknown>): Promise<AdminReadResult<AdminJson>> {
    if (!authorized(ctx)) return { status: "denied" };
    if (!trafficAllowed()) return { status: "recovery_locked" };
    let args: Record<string, unknown>;
    try {
      args = build();
    } catch (error) {
      if (error instanceof Invalid) return { status: "invalid", field: error.field };
      throw error;
    }
    let response: { data: unknown; error: { code?: string } | null };
    try {
      response = await client.rpc(name, { p_environment: environment, ...args });
    } catch {
      return { status: "unavailable" };
    }
    if (response.error) return response.error.code === "22023" ? { status: "invalid", field: "parameters" } : { status: "unavailable" };
    const data = response.data;
    if (data === null || typeof data !== "object" || Array.isArray(data)) return { status: "unavailable" };
    const json = data as AdminJson;
    if (json.outcome === "not_found") return { status: "not_found" };
    return { status: "ok", data: json };
  }

  return {
    summary: (ctx, p) => call(ctx, "read_commerce_admin_summary_v1", () => period(p)),
    listOrders: (ctx, q) =>
      call(ctx, "list_commerce_orders_admin_v1", () => defined({
        ...period(q),
        ...page(q, "p_after_created_at"),
        p_payment_state: oneOf("paymentState", q.paymentState, ENUMS.paymentState),
        p_grant_state: oneOf("grantState", q.grantState, ENUMS.grantState),
        p_financial_state: oneOf("financialState", q.financialState, ENUMS.financialState),
        p_has_open_incident: q.hasOpenIncident === undefined ? undefined : q.hasOpenIncident === true,
        p_search: search(q.search, SEARCH.orders),
      })),
    listPayments: (ctx, q) =>
      call(ctx, "list_commerce_payments_admin_v1", () => {
        if (q.currency !== undefined && (typeof q.currency !== "string" || !/^[a-z]{3}$/.test(q.currency))) throw new Invalid("currency");
        return defined({
          ...period(q),
          ...page(q, "p_after_recorded_at"),
          p_role: oneOf("role", q.role, ENUMS.role),
          p_financial_state: oneOf("financialState", q.financialState, ENUMS.paymentFinancialState),
          p_currency: q.currency,
          p_reconciliation: oneOf("reconciliation", q.reconciliation, ENUMS.reconciliation),
          p_search: search(q.search, SEARCH.payments),
        });
      }),
    listIncidents: (ctx, q) =>
      call(ctx, "list_commerce_incidents_admin_v1", () => defined({
        ...period(q),
        ...page(q, "p_after_created_at"),
        p_incident_type: oneOf("incidentType", q.incidentType, ENUMS.incidentType),
        p_priority: oneOf("priority", q.priority, ENUMS.priority),
        p_state: oneOf("state", q.state, ENUMS.state),
        p_search: search(q.search, SEARCH.incidents),
      })),
    orderSheet: (ctx, orderId) =>
      call(ctx, "read_commerce_order_admin_v2", () => {
        if (typeof orderId !== "string" || !UUID.test(orderId)) throw new Invalid("orderId");
        return { p_order_id: orderId };
      }),
    priceSnapshots: (ctx) => call(ctx, "read_commerce_price_admin_v1", () => ({})),
    async currentPrice(ctx) {
      if (!authorized(ctx)) return { status: "denied" };
      if (!trafficAllowed()) return { status: "recovery_locked" };
      try {
        const response = await client.rpc("read_commerce_active_price_v1", { p_environment: environment });
        if (response.error) return response.error.code === "22023" ? { status: "invalid", field: "parameters" } : { status: "unavailable" };
        const r = response.data as Record<string, unknown> | null;
        if (r === null || typeof r !== "object" || Array.isArray(r)) return { status: "unavailable" };
        // Aucun tarif actif : l'achat n'est pas ouvert (« non configuré » pour le Chef 12).
        if (r.outcome === "none") return { status: "not_configured" };
        const amount = r.amount_cents;
        if (r.outcome !== "active" || typeof amount !== "number" || !Number.isSafeInteger(amount) || r.currency !== "eur"
          || typeof r.version_key !== "string" || typeof r.activated_at !== "string") return { status: "unavailable" };
        return {
          status: "ok",
          data: {
            source: "price_registry", version: r.version_key, amountMinor: amount, activatedAt: r.activated_at,
            currency: "EUR", taxIncluded: true, payment: "one_time",
          },
        };
      } catch {
        return { status: "unavailable" };
      }
    },
  };
}
