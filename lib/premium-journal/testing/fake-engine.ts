// S1/S2 — Double de test du moteur commercial commun, conforme au contrat
// S2-A §5 (fonctions que la migration Codex ajoutera) et aux fonctions admin
// existantes. Réservé aux tests (verrou no-runtime-import). Modélise ce qui
// compte pour le journal : idempotence et identité par opération et par
// référence, règle des dates (§5.0), échéance de dix ans, restauration de la
// base (retour à un instantané), hommages supprimés définitivement, pannes
// avant et après validation de la transaction.
import { activationMemorialId, canonicalJson, canonicalTimestamp, sameTerm, timestampMicros, type GiftIntent, type KeyRequest, type PremiumTerm } from "../premium-journal";
import type {
  AccessEvent, EngineDate, EngineKeyResult, EntitlementState, GrantReplay, IssuedGift, PremiumEngine,
} from "../key-consumption";

type KeyRow = {
  hash: string | null;
  status: "available" | "redeemed" | "revoked";
  operationId?: string;
  request?: KeyRequest;
  result?: "converted" | "held";
  memorialId?: string;
  at?: string;
};
type MemorialRow = { ownerId: string; level: "avis" | "complet"; term: PremiumTerm | null; publishedAt: string | null;
  deletedAt: string | null };
type GrantRow = { memorialId: string; ownerId: string; at: string };
type State = { keys: Map<string, KeyRow>; memorials: Map<string, MemorialRow>; grants: Map<string, GrantRow>; gifts: Map<string, IssuedGift> };

export type EngineFault = "before-commit" | "after-commit";

const clone = (state: State): State => ({
  keys: new Map([...state.keys].map(([k, v]) => [k, { ...v }])),
  memorials: new Map([...state.memorials].map(([k, v]) => [k, { ...v }])),
  grants: new Map([...state.grants].map(([k, v]) => [k, { ...v }])),
  gifts: new Map(state.gifts),
});

/** Dix années calendaires UTC, microsecondes conservées (comme timestamptz). */
const tenYears = (iso: string) => {
  const c = canonicalTimestamp(iso);
  const d = new Date(`${c.slice(0, 19)}Z`);
  d.setUTCFullYear(d.getUTCFullYear() + 10);
  return `${d.toISOString().slice(0, 19)}${c.slice(19)}`;
};

export class FakePremiumEngine implements PremiumEngine {
  state: State = { keys: new Map(), memorials: new Map(), grants: new Map(), gifts: new Map() };
  readonly faults: EngineFault[] = [];
  consumptions = 0;
  /** Dates imposées reçues, pour vérifier la règle §5.0. */
  readonly datedCalls: EngineDate[] = [];
  /** Horloge de la base à la microseconde (timestamptz) ; par défaut, l'horloge des tests. */
  clockText: (() => string) | null = null;
  constructor(public clock: () => Date) {}
  private nowText() { return canonicalTimestamp(this.clockText?.() ?? this.clock().toISOString()); }

  addKey(entitlementId: string, hash: string | null) { this.state.keys.set(entitlementId, { hash, status: "available" }); }
  addMemorial(id: string, ownerId: string, level: "avis" | "complet" = "avis", publishedAt: string | null = null) {
    this.state.memorials.set(id, { ownerId, level, term: null, publishedAt, deletedAt: null });
  }
  /** Première publication (déclencheur `set_memorial_complete_term_v1`). */
  publish(id: string) {
    const m = this.state.memorials.get(id)!;
    m.publishedAt ??= this.nowText();
    if (m.level === "complet" && m.term === null) this.startTerm(m, m.publishedAt);
  }
  permanentlyDelete(id: string) { this.state.memorials.get(id)!.deletedAt = this.clock().toISOString(); }
  /** Restauration de Supabase : retour à l'instantané, les écritures postérieures sont perdues. */
  snapshot(): State { return clone(this.state); }
  restore(snapshot: State) { this.state = clone(snapshot); }

  private fault(at: EngineFault) {
    if (this.faults[0] === at) { this.faults.shift(); throw new Error(`engine fault ${at}`); }
  }

  private date(date: EngineDate): string {
    if ((date.at === null) !== (date.incident === null)) throw new Error("p_at requires p_recovery_incident");
    if (date.at !== null) this.datedCalls.push(date);
    const now = this.nowText();
    return date.at === null || timestampMicros(date.at)! > timestampMicros(now)! ? now : date.at;
  }

  private startTerm(m: MemorialRow, at: string) {
    const start = m.publishedAt !== null && timestampMicros(m.publishedAt)! > timestampMicros(at)! ? m.publishedAt : at;
    m.term = { firstPublishedAt: m.publishedAt!, completeStartedAt: start, completeUntil: tenYears(start) };
  }

  private complete(m: MemorialRow, at: string) {
    m.level = "complet";
    if (m.publishedAt !== null && m.term === null) this.startTerm(m, at);
  }

  private eligible(memorialId: string, ownerId: string): MemorialRow | null {
    const m = this.state.memorials.get(memorialId);
    return m && m.ownerId === ownerId && m.deletedAt === null ? m : null;
  }

  private consumed(key: KeyRow): EngineKeyResult {
    return { kind: "consumed", operation: { operationId: key.operationId!, request: key.request! }, result: key.result!,
      memorialId: key.memorialId!, at: key.at!, term: this.state.memorials.get(key.memorialId!)?.term ?? null };
  }

  async consumeKey(operationId: string, request: KeyRequest, date: EngineDate): Promise<EngineKeyResult> {
    this.fault("before-commit");
    const key = this.state.keys.get(request.entitlementId);
    if (!key) return { kind: "refused", reason: "entitlement_not_found" };
    if (key.status === "redeemed") {
      if (key.operationId !== operationId) return { kind: "consumed_by_other" };
      return canonicalJson(key.request) === canonicalJson(request) ? this.consumed(key) : { kind: "operation_mismatch" };
    }
    if (key.status === "revoked") return { kind: "refused", reason: "entitlement_not_available:revoked" };
    if (key.hash !== request.keyHash) return { kind: "refused", reason: "activation_key_superseded" };
    const when = this.date(date);
    let memorialId: string;
    let result: "converted" | "held" = "converted";
    if (request.target.type === "convert") {
      memorialId = request.target.memorialId;
      const memorial = this.eligible(memorialId, request.ownerId);
      if (!memorial) return { kind: "refused", reason: "target_not_eligible" };
      if (memorial.level === "complet") result = "held";
      else this.complete(memorial, when);
    } else {
      memorialId = activationMemorialId(operationId);
      if (this.state.memorials.get(memorialId)?.deletedAt) return { kind: "refused", reason: "target_not_eligible" };
      this.state.memorials.set(memorialId, { ownerId: request.ownerId, level: "complet", term: null, publishedAt: null, deletedAt: null });
    }
    Object.assign(key, { status: "redeemed", operationId, request, result, memorialId, at: when });
    this.consumptions += 1;
    this.fault("after-commit");
    return this.consumed(key);
  }

  async readEntitlement(entitlementId: string): Promise<EntitlementState | null> {
    const key = this.state.keys.get(entitlementId);
    if (!key) return null;
    return { status: key.status, activationKeyHash: key.hash, consumptionOperationId: key.operationId ?? null,
      memorialId: key.memorialId ?? null, consumedAt: key.at ?? null,
      memorialPermanentlyDeletedAt: key.memorialId ? this.state.memorials.get(key.memorialId)?.deletedAt ?? null : null };
  }

  async readAccessEvent(source: string, externalReference: string): Promise<AccessEvent | null> {
    const grant = this.state.grants.get(`${source}:${externalReference}`);
    if (!grant) return null;
    return { ...grant, term: this.state.memorials.get(grant.memorialId)?.term ?? null };
  }

  /** Attribution Stripe (`commerce_decide_grant_v1`), horloge du moteur. */
  async grant(source: "direct_payment" | "admin", externalReference: string, memorialId: string) {
    const memorial = this.state.memorials.get(memorialId)!;
    return this.replayGrant({ source, externalReference, memorialId, ownerId: memorial.ownerId }, { at: null, incident: null });
  }

  async replayGrant(grant: GrantReplay, date: EngineDate) {
    this.fault("before-commit");
    const ref = `${grant.source}:${grant.externalReference}`;
    const existing = this.state.grants.get(ref);
    if (existing) return existing.memorialId === grant.memorialId ? "already_applied" as const : "operation_mismatch" as const;
    const memorial = this.eligible(grant.memorialId, grant.ownerId);
    if (!memorial) return "refused" as const;
    const at = this.date(date);
    this.complete(memorial, at);
    this.state.grants.set(ref, { memorialId: grant.memorialId, ownerId: grant.ownerId, at });
    this.fault("after-commit");
    return "applied" as const;
  }

  async upgradeAdmin(memorialId: string, ownerId: string, externalReference: string) {
    this.fault("before-commit");
    if (this.state.grants.has(`admin:${externalReference}`)) return "already_complete" as const;
    const memorial = this.eligible(memorialId, ownerId);
    if (!memorial) return "refused" as const;
    if (memorial.level === "complet") return "already_complete" as const;
    const at = this.nowText();
    this.complete(memorial, at);
    this.state.grants.set(`admin:${externalReference}`, { memorialId, ownerId, at });
    this.fault("after-commit");
    return "upgraded" as const;
  }

  async restoreTerm(memorialId: string, term: PremiumTerm, incident: string) {
    if (!incident) throw new Error("restore requires an incident");
    const m = this.state.memorials.get(memorialId);
    if (!m || m.deletedAt !== null || m.level !== "complet") return "refused" as const;
    if (m.term === null) {
      m.term = { ...term };
      m.publishedAt = term.firstPublishedAt; // la date d'origine, sans republication (visibilité inchangée)
      return "restored" as const;
    }
    // Égalité timestamptz : à la microseconde, quelle que soit la représentation.
    return sameTerm(m.term, term) ? "already_equal" as const : "divergent" as const;
  }

  async mutateKey(entitlementId: string, _admin: string, expected: string | null, next: string | null) {
    this.fault("before-commit");
    const key = this.state.keys.get(entitlementId);
    if (!key) return "not_found";
    if (key.status !== "available") return "not_available";
    if (key.hash !== expected) return "key_mismatch";
    if (key.hash === null && next === null) return "no_activation_key";
    if (key.hash === next) return "same_activation_key";
    key.hash = next;
    this.fault("after-commit");
    return next === null ? "invalidated" : "replaced";
  }

  async revokeEntitlement(entitlementId: string) {
    this.fault("before-commit");
    const key = this.state.keys.get(entitlementId);
    if (!key) return "not_found";
    if (key.status !== "available") return "not_available";
    key.status = "revoked";
    this.fault("after-commit");
    return "revoked";
  }

  async issueGift({ operationId, giftId, adminUserId, offerId, keyHash }: GiftIntent, policyVersion: number | null, date: EngineDate) {
    this.fault("before-commit");
    const known = this.state.gifts.get(giftId);
    if (known) return known.keyHash === keyHash && known.adminUserId === adminUserId ? known : "conflict" as const;
    const at = this.date(date);
    const expiresAt = canonicalTimestamp(`${Number(at.slice(0, 4)) + 1}${at.slice(4)}`);
    const gift: IssuedGift = { operationId, giftId, adminUserId, offerId, keyHash, policyVersion: policyVersion ?? 1, at, expiresAt };
    this.state.gifts.set(giftId, gift);
    this.addKey(giftId, keyHash);
    this.fault("after-commit");
    return gift;
  }

  async readGift(giftId: string) { return this.state.gifts.get(giftId) ?? null; }
}
