import type {
  ActivePrice, ChangeResult, PrepareResult, PriceChangeRead, PriceObservation, PriceRegistry, PriceVersion, ProviderRequestResult,
} from "./price-registry";

/**
 * 10-C.2-R1 — SUPPORT DE TEST uniquement (aucun import applicatif).
 *
 * Registre tarifaire en mémoire qui suit la machine à états SQL du
 * registre (prouvée sur PostgreSQL réel par scripts/db/commerce-c2-contract.sh
 * et run-c2.ts) : de quoi observer l'état DURABLE atteint après une
 * interruption, dans les tests de frontières d'autorisation.
 */
export class MemoryRegistry implements PriceRegistry {
  readonly versions = new Map<string, PriceVersion>();
  private seq = 0;
  replayClosed = false;

  constructor(private readonly now: () => string, private readonly actor: string, private readonly product: string) {}

  private id(): string {
    this.seq += 1;
    return `11111111-1111-4111-8111-${String(this.seq).padStart(12, "0")}`;
  }
  private set(id: string, patch: Partial<PriceVersion>): PriceVersion {
    const next = { ...this.versions.get(id)!, ...patch };
    this.versions.set(id, next);
    return next;
  }
  private activeOne(): PriceVersion | null {
    return [...this.versions.values()].find((v) => v.state === "active") ?? null;
  }
  confirmationOf(id: string): string {
    return (id.replace(/-/g, "") + id.replace(/-/g, "")).slice(0, 64);
  }
  seedActive(amountCents: number, priceRef: string): PriceVersion {
    const id = this.id();
    const v: PriceVersion = {
      versionId: id, versionKey: `pv:${id}`, amountCents, currency: "eur", taxBehavior: "inclusive", state: "active", source: "adopt",
      reusesVersionId: null, stripeProductRef: this.product, stripePriceRef: priceRef, stripeLookupKey: `heritage_pv_${id.replace(/-/g, "")}`,
      previousActiveId: null, previousAmountCents: null, createdAt: this.now(), createdBy: this.actor, providerAttempts: 0,
      providerReplayDeadline: null, verifiedAt: this.now(), failureCode: null, activationRequestedAt: this.now(), activatedAt: this.now(),
      activatedBy: this.actor, retiredAt: null, supersededBy: null, closedAt: null, closedBy: null, confirmation: null,
    };
    this.versions.set(id, v);
    return v;
  }
  /** Ce que la base rend : l'empreinte n'existe qu'en « verified ». */
  private view(v: PriceVersion): PriceVersion {
    return { ...v, confirmation: v.state === "verified" ? this.confirmationOf(v.versionId) : null };
  }

  async readActive(): Promise<ActivePrice | null> {
    const a = this.activeOne();
    return a && { versionId: a.versionId, versionKey: a.versionKey, amountCents: a.amountCents, currency: "eur", taxBehavior: "inclusive",
      stripePriceRef: a.stripePriceRef!, stripeProductRef: a.stripeProductRef, activatedAt: a.activatedAt! };
  }
  async readFamilyQuote(): Promise<null> {
    return null;
  }
  async prepare(input: Parameters<PriceRegistry["prepare"]>[0]): Promise<PrepareResult> {
    const existing = [...this.versions.values()].find((v) => v.createdBy === input.actor && (v as PriceVersion & { requestId?: string }).requestId === input.requestId);
    if (existing) return { outcome: "existing", change: this.view(existing) };
    if ([...this.versions.values()].some((v) => ["prepared", "provider_pending", "provider_unknown", "verified", "activating"].includes(v.state))) {
      return { outcome: "refused", reason: "change_in_progress" };
    }
    const active = this.activeOne();
    let ref = input.stripePriceRef ?? null;
    if (input.source === "reuse") ref = this.versions.get(input.reuseVersionId!)!.stripePriceRef;
    const id = this.id();
    const v = {
      versionId: id, versionKey: `pv:${id}`, amountCents: input.amountCents, currency: "eur", taxBehavior: "inclusive", state: "prepared",
      source: input.source, reusesVersionId: input.reuseVersionId ?? null, stripeProductRef: input.productRef, stripePriceRef: ref,
      stripeLookupKey: `heritage_pv_${id.replace(/-/g, "")}`, previousActiveId: active?.versionId ?? null,
      previousAmountCents: active?.amountCents ?? null, createdAt: this.now(), createdBy: input.actor, providerAttempts: 0,
      providerReplayDeadline: null, verifiedAt: null, failureCode: null, activationRequestedAt: null, activatedAt: null, activatedBy: null,
      retiredAt: null, supersededBy: null, closedAt: null, closedBy: null, confirmation: null, requestId: input.requestId,
    } as PriceVersion & { requestId: string };
    this.versions.set(id, v);
    return { outcome: "prepared", change: this.view(v) };
  }
  async beginProviderRequest(...[versionId]: Parameters<PriceRegistry["beginProviderRequest"]>): Promise<ProviderRequestResult> {
    const v = this.versions.get(versionId)!;
    if (v.source !== "create" || !["prepared", "provider_pending", "provider_unknown"].includes(v.state)) return { outcome: "not_needed", state: v.state };
    if (v.state !== "prepared" && this.replayClosed) return { outcome: "replay_closed", change: this.view(v) };
    const next = this.set(versionId, { state: "provider_pending", providerAttempts: v.providerAttempts + 1 });
    return { outcome: v.state === "prepared" ? "request" : "replay", idempotencyKey: `heritage-price:${versionId}`, change: this.view(next) };
  }
  async recordProviderFailure(...[versionId, , kind, code]: Parameters<PriceRegistry["recordProviderFailure"]>): Promise<ChangeResult> {
    const v = this.set(versionId, kind === "unknown" ? { state: "provider_unknown", failureCode: code } : { state: "failed", failureCode: code, closedAt: this.now() });
    return { outcome: kind === "unknown" ? "unknown" : "failed", change: this.view(v) };
  }
  async recordObservation(versionId: string, _actor: string, o: PriceObservation): Promise<ChangeResult> {
    const v = this.versions.get(versionId)!;
    const issues: string[] = [];
    if (v.stripePriceRef !== null && v.stripePriceRef !== o.price_id) issues.push("price_id");
    if (o.unit_amount !== v.amountCents) issues.push("amount");
    if (!o.active) issues.push("price_inactive");
    if (v.source === "create" && o.metadata_version !== v.versionKey) issues.push("not_this_version");
    if (issues.length === 0) {
      const next = this.set(versionId, { state: "verified", stripePriceRef: v.stripePriceRef ?? o.price_id, verifiedAt: this.now() });
      return { outcome: "verified", change: this.view(next) };
    }
    const next = this.set(versionId, { state: "failed", failureCode: issues.join(","), closedAt: this.now() });
    return { outcome: "failed", change: this.view(next), issues };
  }
  async beginActivation(versionId: string, _actor: string, confirmation: string): Promise<ChangeResult> {
    const v = this.versions.get(versionId)!;
    if (v.state === "activating") return { outcome: "activating", change: this.view(v), stripePriceRef: v.stripePriceRef!, previousStripePriceRef: null };
    if (v.state !== "verified") return { outcome: "refused", reason: "not_verified", state: v.state };
    if (confirmation !== this.confirmationOf(versionId)) return { outcome: "refused", reason: "confirmation_mismatch" };
    const next = this.set(versionId, { state: "activating", activationRequestedAt: this.now() });
    return { outcome: "activating", change: this.view(next), stripePriceRef: next.stripePriceRef!, previousStripePriceRef: null };
  }
  async completeActivation(versionId: string, _actor: string, pointer: string | null): Promise<ChangeResult> {
    const v = this.versions.get(versionId)!;
    if (v.state === "active") return { outcome: "already_active", change: this.view(v) };
    if (v.state !== "activating") return { outcome: "refused", reason: "not_activating", state: v.state };
    if (pointer !== v.stripePriceRef) return { outcome: "refused", reason: "pointer_mismatch" };
    const old = this.activeOne();
    if (old) this.set(old.versionId, { state: "retired", retiredAt: this.now(), supersededBy: versionId });
    return { outcome: "activated", change: this.view(this.set(versionId, { state: "active", activatedAt: this.now(), activatedBy: this.actor })) };
  }
  async cancelActivation(versionId: string, _actor: string, pointer: string | null): Promise<ChangeResult> {
    const v = this.versions.get(versionId)!;
    if (v.state !== "activating") return { outcome: "refused", reason: "not_activating", state: v.state };
    if (pointer === v.stripePriceRef) return { outcome: "refused", reason: "pointer_not_restored" };
    return { outcome: "cancelled", change: this.view(this.set(versionId, { state: "verified" })) };
  }
  async abandon(versionId: string): Promise<ChangeResult> {
    const v = this.versions.get(versionId)!;
    if (v.state === "activating") return { outcome: "refused", reason: "activation_in_progress" };
    return { outcome: "abandoned", change: this.view(this.set(versionId, { state: "abandoned", closedAt: this.now() })) };
  }
  async readChange(versionId: string): Promise<PriceChangeRead | null> {
    const v = this.versions.get(versionId);
    return v ? { change: this.view(v), nextStep: "none", history: [], historyTotal: 0 } : null;
  }
  async listVersions() {
    return { items: [...this.versions.values()].map((v) => this.view(v)), nextCursor: null };
  }
}

