// T5-B2 — vague 2, lot B2.5. Spécification : docs/hh1-cles.md.
//
// Une époque = une clé de signature (K_sig) = une clé de scellement (K_enc).
// Les certificats et révocations sont signés par une racine Ed25519 hors
// ligne ; ce module les vérifie et rend, pour une époque, la `authorityKey`
// et la `keyId` qu'attend Hh1Durability, sans rien changer à ce dernier.
//
// Antidatage : `decidedAt` est déclaré par le signataire. Une révocation pour
// compromission ne se fie donc pas à la date : elle porte une coupe de
// confiance (rang, digest) signée par la racine. Toute décision au-delà de la
// coupe est rejetée, quelle que soit sa date ; la coupe elle-même est vérifiée
// contre la chaîne. Le retrait ordinaire (sans compromission) se fie à la date.
//
// Aucun runtime n'importe ce module en vague 2 (verrou no-runtime-import).
import { createPublicKey, sign, verify, type KeyObject } from "node:crypto";
import { canonical, dateMillis, digest, opaqueId, verifySigned, type Decision, type Head, type Signed } from "./hh1-proof";

export type KeyCertificate = {
  version: 1;
  environment: string;
  epoch: string;
  keyId: string;
  /** Clé publique Ed25519, SPKI DER, hexadécimal. */
  publicKey: string;
  validFrom: string;
  /** SHA-256 de K_enc : lie la clé de scellement à l'époque sans la révéler. */
  encryptionKeyDigest: string;
};

export type TrustedCut = { rank: number; digest: string | null };

export type KeyRevocation =
  | { version: 1; environment: string; keyId: string; revokedAt: string; reason: "retired" }
  /** Compromission : la date ne protège plus, seule la coupe fait foi. */
  | { version: 1; environment: string; keyId: string; revokedAt: string; reason: "compromise"; trustedCut: TrustedCut };

type RootDomain = "key-certificate" | "key-revocation";
const message = (domain: RootDomain, value: unknown) =>
  Buffer.from(`heritage-hh1-v1:${domain}:\n${canonical(value as never)}`);
const hexDigest = /^[a-f0-9]{64}$/;
const keyIdPattern = /^[a-z0-9][a-z0-9-]{0,62}$/;

export class Hh1KeyError extends Error {
  constructor(reason: string) {
    super(`HH1 key ${reason}`);
    this.name = "Hh1KeyError";
  }
}

/** Cérémonie (vague 4) et tests : signe par la racine. Aucune clé n'est stockée ici. */
export function rootSign<T extends KeyCertificate | KeyRevocation>(domain: RootDomain, value: T, root: KeyObject): Signed<T> {
  return { value, signature: sign(null, message(domain, value), root).toString("hex") };
}

function verifyRoot<T>(domain: RootDomain, proof: Signed<T>, root: KeyObject): T {
  if (!proof || typeof proof.signature !== "string" || !/^[0-9a-f]{128}$/.test(proof.signature) ||
      !verify(null, message(domain, proof.value), root, Buffer.from(proof.signature, "hex"))) {
    throw new Hh1KeyError(`${domain} not signed by the root`);
  }
  return proof.value;
}

function assertCertificate(value: KeyCertificate, environment: string): KeyObject {
  if (value?.version !== 1 || value.environment !== environment || !opaqueId.test(value.epoch) ||
      !keyIdPattern.test(value.keyId) || !hexDigest.test(value.encryptionKeyDigest) ||
      typeof value.publicKey !== "string" || !/^(?:[0-9a-f]{2})+$/.test(value.publicKey)) {
    throw new Hh1KeyError("certificate malformed");
  }
  dateMillis(value.validFrom);
  const key = createPublicKey({ key: Buffer.from(value.publicKey, "hex"), format: "der", type: "spki" });
  if (key.asymmetricKeyType !== "ed25519") throw new Hh1KeyError("certificate is not Ed25519");
  return key;
}

function assertRevocation(value: KeyRevocation, environment: string): void {
  if (value?.version !== 1 || value.environment !== environment || !keyIdPattern.test(value.keyId) ||
      (value.reason !== "retired" && value.reason !== "compromise")) throw new Hh1KeyError("revocation malformed");
  dateMillis(value.revokedAt);
  if (value.reason === "compromise") {
    const cut = value.trustedCut;
    if (!cut || !Number.isSafeInteger(cut.rank) || cut.rank < 0 ||
        (cut.rank === 0 ? cut.digest !== null : typeof cut.digest !== "string" || !hexDigest.test(cut.digest))) {
      throw new Hh1KeyError("compromise revocation without a valid trusted cut");
    }
  }
}

export type EpochKey = {
  epoch: string;
  keyId: string;
  /** À passer tel quel comme `authorityKey` à Hh1Durability. */
  authorityKey: KeyObject;
  validFrom: string;
  encryptionKeyDigest: string;
  revocation: KeyRevocation | null;
};

/**
 * Trousseau vérifié d'un environnement. Toute pièce invalide fait échouer la
 * construction (fail-closed) : on ne vérifie jamais avec un trousseau partiel.
 */
export class Hh1KeyRing {
  private readonly epochs = new Map<string, EpochKey>();

  constructor(readonly environment: string, root: KeyObject,
    certificates: Signed<KeyCertificate>[], revocations: Signed<KeyRevocation>[] = []) {
    if (root.asymmetricKeyType !== "ed25519" || root.type !== "public") throw new Hh1KeyError("root must be an Ed25519 public key");
    const keyIds = new Set<string>();
    for (const proof of certificates) {
      const value = verifyRoot("key-certificate", proof, root);
      const authorityKey = assertCertificate(value, environment);
      if (this.epochs.has(value.epoch)) throw new Hh1KeyError("two certificates for one epoch");
      if (keyIds.has(value.keyId)) throw new Hh1KeyError("keyId reused across epochs");
      keyIds.add(value.keyId);
      this.epochs.set(value.epoch, { epoch: value.epoch, keyId: value.keyId, authorityKey, validFrom: value.validFrom,
        encryptionKeyDigest: value.encryptionKeyDigest, revocation: null });
    }
    for (const proof of revocations) {
      const value = verifyRoot("key-revocation", proof, root);
      assertRevocation(value, environment);
      const target = [...this.epochs.values()].find((entry) => entry.keyId === value.keyId);
      if (!target) throw new Hh1KeyError("revocation of an uncertified key");
      if (target.revocation) throw new Hh1KeyError("two revocations for one key");
      target.revocation = value;
    }
  }

  /** Clé d'une époque, pour instancier Hh1Durability. Lève si l'époque n'est pas certifiée. */
  epoch(epoch: string): EpochKey {
    const entry = this.epochs.get(epoch);
    if (!entry) throw new Hh1KeyError("epoch not certified");
    return entry;
  }

  /** K_enc présentée = K_enc certifiée pour l'époque. */
  assertEncryptionKey(epoch: string, encryptionKey: Buffer): void {
    if (createHashHex(encryptionKey) !== this.epoch(epoch).encryptionKeyDigest) throw new Hh1KeyError("encryption key mismatch");
  }

  /**
   * Décision signée valide : époque certifiée, signature par la clé de
   * l'époque, `decidedAt ≥ validFrom`, et selon la révocation :
   * - retrait : `decidedAt < revokedAt` ;
   * - compromission : `rank ≤ trustedCut.rank`, quelle que soit la date.
   */
  assertDecision(proof: Signed<Decision>): Decision {
    const decision = proof?.value;
    if (!decision || decision.environment !== this.environment) throw new Hh1KeyError("decision of another environment");
    const key = this.epoch(decision.epoch);
    verifySigned("decision", proof, key.authorityKey);
    if (dateMillis(decision.decidedAt) < dateMillis(key.validFrom)) throw new Hh1KeyError("decision before key validity");
    const revocation = key.revocation;
    if (revocation?.reason === "retired" && dateMillis(decision.decidedAt) >= dateMillis(revocation.revokedAt)) {
      throw new Hh1KeyError("decision after key retirement");
    }
    if (revocation?.reason === "compromise" && decision.rank > revocation.trustedCut.rank) {
      throw new Hh1KeyError("decision beyond the trusted cut of a compromised key");
    }
    return decision;
  }

  /**
   * Tête signée valide pour un défi émis à `challengedAt` (horloge du
   * vérifieur, jamais celle du signataire). Une clé révoquée, quel qu'en
   * soit le motif, ne peut plus attester une tête après sa révocation.
   */
  assertHead(proof: Signed<Head>, challengedAt: string): Head {
    const head = proof?.value;
    if (!head || head.environment !== this.environment) throw new Hh1KeyError("head of another environment");
    const key = this.epoch(head.epoch);
    verifySigned("head", proof, key.authorityKey);
    const at = dateMillis(challengedAt);
    if (at < dateMillis(key.validFrom)) throw new Hh1KeyError("head before key validity");
    if (key.revocation && at >= dateMillis(key.revocation.revokedAt)) throw new Hh1KeyError("head after key revocation");
    return head;
  }

  /**
   * Coupe de confiance d'une époque compromise, à confronter à la chaîne :
   * l'entrée au rang de la coupe doit avoir exactement ce digest. Rend null
   * pour une époque non compromise.
   */
  trustedCut(epoch: string): TrustedCut | null {
    const revocation = this.epoch(epoch).revocation;
    return revocation?.reason === "compromise" ? revocation.trustedCut : null;
  }
}

function createHashHex(value: Buffer): string {
  return digest(value.toString("hex"));
}

/** Empreinte certifiable d'une K_enc (SHA-256 de sa forme hexadécimale). */
export function encryptionKeyDigest(encryptionKey: Buffer): string {
  return createHashHex(encryptionKey);
}
