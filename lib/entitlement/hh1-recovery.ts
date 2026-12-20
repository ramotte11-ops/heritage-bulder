// T5-B2 — finalisation vague 4, arbitrage PO n° 5 (clés de secours).
// Contrat : docs/hh1-v4-recuperation.md.
//
// Moyens de récupération conservés de façon INSTITUTIONNELLE, chez les
// fournisseurs existants, sans dépositaire humain : un secret de secours
// (racine de révocation, séquestre de K_enc) est partagé en DEUX PARTS, de
// sorte que :
//   - une part seule ne révèle RIEN du secret (masque jetable : part 1 =
//     aléa uniforme, part 2 = secret XOR aléa) ;
//   - les deux parts vivent dans des DOMAINES DE COMPROMISSION DISJOINTS
//     (`assertSeparated`) : jamais deux parts sous un même compte, projet,
//     rôle ou secret d'accès commun ; la vérification est faite AVANT tout
//     partage, et le refus est définitif (pas de contournement « pour
//     l'autonomie ») ;
//   - la reconstitution vérifie l'empreinte publique du secret (pour le
//     séquestre : `encryptionKeyDigest` du certificat d'époque) et refuse
//     deux parts d'un même domaine, de deux partages différents ou altérées.
//
// Ce module ne stocke rien et n'a aucun accès réseau. Aucun runtime ne
// l'importe (verrou no-runtime-import).
import { randomBytes, timingSafeEqual } from "node:crypto";
import { digest } from "./hh1-proof";

export type RecoveryPurpose = "revocation-root" | "encryption-escrow";

/** Lieu de conservation d'une part, et les domaines de compromission qui y donnent accès. */
export type RecoveryPlacement = {
  /** Nom stable du lieu (ex. « supabase-b:role-hh1-recovery »). */
  location: string;
  /**
   * Tout ce dont la compromission suffit à lire la part : compte fournisseur,
   * projet, rôle, clé d'accès, personne. Deux placements qui partagent un seul
   * élément ne sont PAS séparés.
   */
  compromiseDomains: readonly string[];
};

export type RecoveryPart = {
  version: 1;
  purpose: RecoveryPurpose;
  environment: string;
  /** Époque concernée pour un séquestre ; null pour la racine de révocation. */
  epoch: string | null;
  index: 1 | 2;
  location: string;
  partnerLocation: string;
  /** Identifiant du partage : les deux parts d'un même partage le portent. */
  splitId: string;
  /** Part, hexadécimal. */
  share: string;
  /** Empreinte publique du secret (SHA-256 de sa forme hexadécimale, comme encryptionKeyDigest). */
  secretDigest: string;
};

export class Hh1RecoveryError extends Error {
  constructor(reason: string) {
    super(`HH1 recovery ${reason}`);
    this.name = "Hh1RecoveryError";
  }
}

const secretDigestOf = (secret: Buffer) => digest(secret.toString("hex"));

/** Refuse deux placements qui partagent un domaine de compromission, ou un même lieu. */
export function assertSeparated(a: RecoveryPlacement, b: RecoveryPlacement): void {
  if (!a.location || !b.location || a.location === b.location) throw new Hh1RecoveryError("parts must live in two distinct locations");
  if (a.compromiseDomains.length === 0 || b.compromiseDomains.length === 0) {
    throw new Hh1RecoveryError("compromise domains must be declared for each location");
  }
  const shared = a.compromiseDomains.filter((d) => b.compromiseDomains.includes(d));
  if (shared.length > 0) throw new Hh1RecoveryError(`parts share a compromise domain (${shared.join(", ")})`);
}

/** Partage un secret de secours en deux parts, après vérification de la séparation des lieux. */
export function splitSecret(secret: Buffer, options: { purpose: RecoveryPurpose; environment: string; epoch: string | null;
  placements: [RecoveryPlacement, RecoveryPlacement] }): [RecoveryPart, RecoveryPart] {
  const [a, b] = options.placements;
  assertSeparated(a, b);
  if (secret.length < 32) throw new Hh1RecoveryError("secret too short");
  if ((options.purpose === "encryption-escrow") !== (options.epoch !== null)) {
    throw new Hh1RecoveryError("an escrow names its epoch; a revocation root names none");
  }
  const pad = randomBytes(secret.length);
  const other = Buffer.alloc(secret.length);
  for (let i = 0; i < secret.length; i++) other[i] = secret[i] ^ pad[i];
  const common = { version: 1 as const, purpose: options.purpose, environment: options.environment, epoch: options.epoch,
    splitId: randomBytes(16).toString("hex"), secretDigest: secretDigestOf(secret) };
  return [
    { ...common, index: 1, location: a.location, partnerLocation: b.location, share: pad.toString("hex") },
    { ...common, index: 2, location: b.location, partnerLocation: a.location, share: other.toString("hex") },
  ];
}

/**
 * Reconstitue le secret (procédure de sinistre seulement). `expectedDigest`
 * est l'empreinte publique attendue (certificat d'époque, clé publique de
 * révocation publiée) : une part altérée ou étrangère est refusée.
 */
export function combineParts(first: RecoveryPart, second: RecoveryPart, expectedDigest: string): Buffer {
  const [p1, p2] = first.index === 1 ? [first, second] : [second, first];
  if (p1.version !== 1 || p2.version !== 1 || p1.index !== 1 || p2.index !== 2) throw new Hh1RecoveryError("parts malformed");
  if (p1.splitId !== p2.splitId || p1.purpose !== p2.purpose || p1.environment !== p2.environment || p1.epoch !== p2.epoch ||
      p1.secretDigest !== p2.secretDigest) throw new Hh1RecoveryError("parts belong to different splits");
  if (p1.location === p2.location || p1.partnerLocation !== p2.location || p2.partnerLocation !== p1.location) {
    throw new Hh1RecoveryError("parts do not come from their two declared locations");
  }
  if (!/^(?:[0-9a-f]{2})+$/.test(p1.share) || p1.share.length !== p2.share.length || !/^(?:[0-9a-f]{2})+$/.test(p2.share)) {
    throw new Hh1RecoveryError("parts malformed");
  }
  const x = Buffer.from(p1.share, "hex");
  const y = Buffer.from(p2.share, "hex");
  const secret = Buffer.alloc(x.length);
  for (let i = 0; i < x.length; i++) secret[i] = x[i] ^ y[i];
  const actual = Buffer.from(secretDigestOf(secret), "hex");
  const expected = /^[0-9a-f]{64}$/.test(expectedDigest) ? Buffer.from(expectedDigest, "hex") : Buffer.alloc(32);
  if (!timingSafeEqual(actual, expected) || p1.secretDigest !== expectedDigest) {
    secret.fill(0);
    throw new Hh1RecoveryError("reconstructed secret does not match its public digest");
  }
  return secret;
}
