// T5-B2 — vague 3, lot B. Sécurisation avant confirmation (arbitrage 2, 3).
//
// Ordre imposé, sans modifier Hh1Durability :
//   décision (autorité S1) → copies durables REQUISES (S2, S3)
//   → projection (effet sur le droit) → confirmation à la famille.
//
// Hh1SecuredProjection enveloppe la projection : son `apply`, appelé par
// Hh1Durability juste après la décision et avant toute réponse, n'applique
// l'effet qu'une fois la décision signée ET son reçu présents, identiques,
// dans chaque copie requise. Conséquences :
//
// - aucune décision n'a d'effet (droit, ancrage, message de confirmation)
//   sans exister en au moins trois lieux (S1, S2, S3) ;
// - copie indisponible : rien n'est appliqué, l'issue reste inconnue
//   (Hh1SinkUnresolved), la famille voit « confirmation en cours » et le
//   réconciliateur reprend à l'identique. Jamais un refus ;
// - copie DIFFÉRENTE au même rang (`conflict`) : l'autorité réemploie un rang
//   (retour en arrière de S1, restauration, falsification). Rien n'est
//   appliqué, le mode sûr est requis (Hh1CopyConflict, non transitoire).
//
// Aucun verrou local : l'exclusion repose sur la création conditionnelle de
// chaque puits et sur l'autorité. Aucun runtime n'importe ce module.
import type { Hh1Authority, Hh1Projection, Hh1Receipts } from "./hh1-durability";
import { recordText, type Hh1Sink, type Verifier } from "./hh1-continuity";
import { canonical, digest, type Decision } from "./hh1-proof";

export type RequiredCopy = { name: string; sink: Hh1Sink };

/** Copie différente au même rang : retour en arrière ou falsification. Mode sûr ; jamais à réessayer tel quel. */
export class Hh1CopyConflict extends Error {
  constructor(readonly rank: number, readonly copies: string[]) {
    super(`HH1 copy conflict at rank ${rank}`);
    this.name = "Hh1CopyConflict";
  }
}

export type SecuredProjectionOptions = {
  epoch: string;
  /** La MÊME instance que celle passée à Hh1Durability : décision et reçu sont déjà en cache, sans appel de plus. */
  authority: Pick<Hh1Authority, "at">;
  receipts: Hh1Receipts;
  projection: Hh1Projection;
  /** Copies requises avant tout effet (arbitrage 2 : S2 et S3). Au moins deux. */
  copies: RequiredCopy[];
  /** Trousseau certifié (Hh1KeyRing.assertDecision) : rien de non certifié n'est copié. */
  verify: Verifier;
  /** Signal de mode sûr (alerte), sans toucher à la garde commerciale. */
  onSafeMode?: (reason: Hh1CopyConflict) => void;
};

export class Hh1SecuredProjection implements Hh1Projection {
  constructor(private readonly options: SecuredProjectionOptions) {
    const names = new Set(options.copies.map((c) => c.name));
    if (options.copies.length < 2 || names.size !== options.copies.length) {
      throw new Error("HH1 requires at least two distinct durable copies");
    }
  }

  reserve(...args: Parameters<Hh1Projection["reserve"]>) {
    return this.options.projection.reserve(...args);
  }

  advance(operationId: string, generation: number) {
    return this.options.projection.advance(operationId, generation);
  }

  async apply(decision: Decision, attestationDigest: string): Promise<"applied" | "cancelled"> {
    await this.secure(decision, attestationDigest);
    return this.options.projection.apply(decision, attestationDigest);
  }

  /** Copie la décision et son reçu dans chaque copie requise ; lève si une seule manque. Idempotent. */
  async secure(decision: Decision, attestationDigest: string): Promise<void> {
    const { epoch, authority, receipts, copies, verify } = this.options;
    const entry = await authority.at(decision.rank);
    if (entry === null || canonical(entry.value) !== canonical(decision) || digest(canonical(entry)) !== attestationDigest) {
      throw new Error("HH1 decision to secure is not the chained one");
    }
    verify(entry);
    const receipt = await receipts.read(`${decision.epoch}/${decision.operationId}/${decision.generation}`);
    if (decision.epoch !== epoch || receipt === null || digest(receipt) !== decision.candidateDigest) {
      throw new Error("HH1 decision receipt missing");
    }
    const record = recordText({ decision: entry, receipt });
    const outcomes = await Promise.allSettled(copies.map((copy) => copy.sink.put(epoch, decision.rank, record)));
    const conflicting = copies.filter((_, i) => outcomes[i].status === "fulfilled" &&
      (outcomes[i] as PromiseFulfilledResult<string>).value === "conflict").map((c) => c.name);
    if (conflicting.length) {
      const conflict = new Hh1CopyConflict(decision.rank, conflicting);
      this.options.onSafeMode?.(conflict);
      throw conflict;
    }
    const failed = outcomes.find((o) => o.status === "rejected");
    if (failed) throw (failed as PromiseRejectedResult).reason;
  }
}
