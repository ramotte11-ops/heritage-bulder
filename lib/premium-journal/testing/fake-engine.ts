// S1 — Double de test du moteur commercial commun, conforme au contrat
// transactionnel proposé au Chef 10 (docs/s1-journal-independant.md §5).
// Réservé aux tests (verrou no-runtime-import). Modélise ce qui compte pour
// la réserve : idempotence par opération et par référence, dates d'origine,
// restauration de la base (retour à un instantané), pannes avant et après
// validation de la transaction.
import { activationMemorialId, type KeyRequest } from "../premium-journal";
import type { EngineGrantResult, EngineKeyResult, PremiumEngine } from "../key-consumption";

type KeyRow = {
  hash: string;
  status: "available" | "redeemed" | "revoked";
  consumedBy?: string;
  result?: "converted" | "held";
  memorialId?: string;
  at?: string;
};
type MemorialRow = { ownerId: string; level: "avis" | "complet" };
type State = { keys: Map<string, KeyRow>; memorials: Map<string, MemorialRow>; grants: Map<string, { memorialId: string; at: string }> };

export type EngineFault = "before-commit" | "after-commit";

const clone = (state: State): State => ({
  keys: new Map([...state.keys].map(([k, v]) => [k, { ...v }])),
  memorials: new Map([...state.memorials].map(([k, v]) => [k, { ...v }])),
  grants: new Map([...state.grants].map(([k, v]) => [k, { ...v }])),
});

export class FakePremiumEngine implements PremiumEngine {
  state: State = { keys: new Map(), memorials: new Map(), grants: new Map() };
  readonly faults: EngineFault[] = [];
  consumptions = 0;
  constructor(public clock: () => Date) {}

  addKey(entitlementId: string, hash: string) { this.state.keys.set(entitlementId, { hash, status: "available" }); }
  addMemorial(id: string, ownerId: string, level: "avis" | "complet" = "avis") {
    this.state.memorials.set(id, { ownerId, level });
  }
  /** Restauration de Supabase : retour à l'instantané, les écritures postérieures sont perdues. */
  snapshot(): State { return clone(this.state); }
  restore(snapshot: State) { this.state = clone(snapshot); }

  private fault(at: EngineFault) {
    if (this.faults[0] === at) { this.faults.shift(); throw new Error(`engine fault ${at}`); }
  }

  private date(at: string | null): string {
    const now = this.clock();
    // Contrat : une date imposée n'est jamais postérieure à l'horloge de la base.
    return at === null || Date.parse(at) > now.getTime() ? now.toISOString() : at;
  }

  async consumeKey(operationId: string, request: KeyRequest, at: string | null): Promise<EngineKeyResult> {
    this.fault("before-commit");
    const key = this.state.keys.get(request.entitlementId);
    if (!key) return { kind: "refused", reason: "entitlement_not_found" };
    if (key.status === "redeemed") {
      return key.consumedBy === operationId
        ? { kind: "consumed", result: key.result!, memorialId: key.memorialId!, at: key.at! }
        : { kind: "consumed_by_other" };
    }
    if (key.status !== "available") return { kind: "refused", reason: `entitlement_not_available:${key.status}` };
    if (key.hash !== request.keyHash) return { kind: "refused", reason: "activation_key_superseded" };
    const when = this.date(at);
    let memorialId: string;
    let result: "converted" | "held" = "converted";
    if (request.target.type === "convert") {
      memorialId = request.target.memorialId;
      const memorial = this.state.memorials.get(memorialId);
      if (!memorial || memorial.ownerId !== request.ownerId) return { kind: "refused", reason: "memorial_not_eligible" };
      if (memorial.level === "complet") result = "held";
      else memorial.level = "complet";
    } else {
      memorialId = activationMemorialId(operationId);
      this.state.memorials.set(memorialId, { ownerId: request.ownerId, level: "complet" });
    }
    Object.assign(key, { status: "redeemed", consumedBy: operationId, result, memorialId, at: when });
    this.consumptions += 1;
    this.fault("after-commit");
    return { kind: "consumed", result, memorialId, at: when };
  }

  /** Attribution Stripe ou administrative (commerce_decide_grant_v1 / upgrade_memorial_access_v1). */
  async grant(source: string, externalReference: string, memorialId: string, at: string | null = null): Promise<EngineGrantResult & string> {
    const ref = `${source}:${externalReference}`;
    const existing = this.state.grants.get(ref);
    if (existing) return existing.memorialId === memorialId ? "already_applied" : "refused";
    const memorial = this.state.memorials.get(memorialId);
    if (!memorial) return "refused";
    memorial.level = "complet";
    this.state.grants.set(ref, { memorialId, at: this.date(at) });
    return "applied";
  }

  grantAt(source: string, externalReference: string) { return this.state.grants.get(`${source}:${externalReference}`)?.at ?? null; }

  async replayGrant(grant: { source: "direct_payment" | "admin"; externalReference: string; memorialId: string; ownerId: string; at: string }) {
    const memorial = this.state.memorials.get(grant.memorialId);
    if (!memorial || memorial.ownerId !== grant.ownerId) return "refused" as const;
    return this.grant(grant.source, grant.externalReference, grant.memorialId, grant.at);
  }
}
