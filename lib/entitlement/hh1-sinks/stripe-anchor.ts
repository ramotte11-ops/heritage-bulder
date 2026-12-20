// T5-B2 — vague 3, lot A. Ancrages Stripe complémentaires (arbitrage 2) et
// identifiants HH1 dérivés d'une commande Stripe. Contrat commun proposé au
// Chef 10 : docs/hh1-contrat-stripe.md (aucune modification de son chantier).
//
// Un ancrage est un TÉMOIN, jamais une autorité : il recopie, dans les
// métadonnées du PaymentIntent payé, l'empreinte {environnement, époque, rang,
// digest} de la décision HH1 déjà prise pour ce paiement. Il ne crée, ne
// modifie et n'attribue aucun droit. La continuité l'utilise pour prouver
// qu'une décision existe : un ancrage qu'aucune copie ne couvre est un TROU
// (mode sûr, aucune reconstruction), jamais une raison d'attribuer.
//
// L'ancrage n'est jamais remplacé : une valeur différente déjà présente est
// un conflit (alerte), pas une mise à jour.
//
// Complément contractuel Chef 10 (préparation vague 4) : Stripe ne garantit
// AUCUNE écriture conditionnelle sur une métadonnée. La lecture préalable et
// la relecture de `anchorDecision` détectent un conflit, elles ne
// l'EMPÊCHENT pas : deux écrivains de valeurs différentes peuvent tous deux
// lire « absent », écrire, et le dernier l'emporte. La garantie d'unicité est
// donc portée EN AMONT par l'autorité HERITAGE :
//   - un paiement n'est ancré que par `anchorOrderDecision`, qui exige que la
//     décision soit celle de l'opération DÉRIVÉE de la commande payée
//     (stripeDirectIds) ;
//   - l'autorité ne décide qu'une fois par opération (I1) et un rang ne porte
//     qu'une décision (I2) ;
//   - la valeur est une fonction pure de cette décision unique.
// Il n'existe donc qu'UNE valeur canonique possible par commande : des
// écrivains concurrents légitimes écrivent les mêmes octets. Une autre valeur
// ne peut venir que d'une anomalie (rang réemployé, falsification), que la
// continuité signale (conflit, mode sûr). Réserve portée au dossier de
// relecture et au protocole H-ANCHOR.
//
// Aucun runtime n'importe ce module (verrou no-runtime-import).
import { createHash } from "node:crypto";
import { Hh1SinkUnresolved, type Witness } from "../hh1-continuity";
import { canonical, digest, opaqueId, type Decision, type Signed } from "../hh1-proof";

/** Clé de métadonnée réservée à HH1 sur le PaymentIntent (espace `heritage_hh1_`). */
export const HH1_ANCHOR_KEY = "heritage_hh1_anchor_v1";

/** Port minimal : lecture et écriture des métadonnées d'un PaymentIntent. */
export interface Hh1StripeAnchorPort {
  /** Métadonnées du PaymentIntent ; null s'il n'existe pas (absence prouvée par Stripe). Lève sinon. */
  readMetadata(paymentIntentId: string): Promise<Readonly<Record<string, string>> | null>;
  /** Fusion de clés (sémantique Stripe : seules les clés fournies changent). */
  writeMetadata(paymentIntentId: string, entries: Record<string, string>): Promise<void>;
}

const paymentIntentId = /^pi_[A-Za-z0-9]{8,64}$/;
const hex64 = /^[0-9a-f]{64}$/;

export function anchorValue(decision: Decision): string {
  return [decision.environment, decision.epoch, String(decision.rank), digest(canonical(decision))].join(":");
}

export function parseAnchor(value: string): { environment: string; epoch: string; rank: number; digest: string } | null {
  const parts = value.split(":");
  if (parts.length !== 4) return null;
  const [environment, epoch, rankText, entryDigest] = parts;
  const rank = Number(rankText);
  if (!/^[a-z0-9-]{1,32}$/.test(environment) || !opaqueId.test(epoch) || !/^[1-9]\d{0,14}$/.test(rankText) ||
      !Number.isSafeInteger(rank) || !hex64.test(entryDigest)) return null;
  return { environment, epoch, rank, digest: entryDigest };
}

/**
 * Pose l'ancrage d'une décision ACCEPTÉE sur son paiement. Idempotent.
 * Un refus n'est jamais ancré : un paiement ne prouve qu'une attribution.
 */
export async function anchorDecision(port: Hh1StripeAnchorPort, payment: string, entry: Signed<Decision>):
  Promise<"stored" | "exists-identical" | "conflict"> {
  if (!paymentIntentId.test(payment)) throw new Error("Invalid HH1 payment reference");
  if (entry.value.accepted !== true) throw new Error("HH1 refusal is never anchored");
  const value = anchorValue(entry.value);
  const read = async (step: string) => {
    try {
      return await port.readMetadata(payment);
    } catch {
      throw new Hh1SinkUnresolved("stripe", step);
    }
  };
  const before = await read("read");
  if (before === null) throw new Error("HH1 anchored payment not found");
  if (before[HH1_ANCHOR_KEY] === value) return "exists-identical";
  if (before[HH1_ANCHOR_KEY] !== undefined && before[HH1_ANCHOR_KEY] !== "") return "conflict";
  try {
    await port.writeMetadata(payment, { [HH1_ANCHOR_KEY]: value });
  } catch {
    // Issue inconnue : la relecture tranche.
  }
  const after = await read("readback");
  if (after?.[HH1_ANCHOR_KEY] === value) return "stored";
  if (after?.[HH1_ANCHOR_KEY]) return "conflict";
  throw new Hh1SinkUnresolved("stripe", "write");
}

/**
 * Témoins Stripe d'une époque. Un ancrage illisible ou d'un autre
 * environnement est rapporté à part (`invalid`) : jamais ignoré en silence.
 */
export async function stripeWitnesses(port: Hh1StripeAnchorPort, payments: readonly string[], environment: string,
  epoch: string): Promise<{ witnesses: Witness[]; invalid: string[]; unanchored: string[] }> {
  const witnesses: Witness[] = [];
  const invalid: string[] = [];
  const unanchored: string[] = [];
  for (const payment of payments) {
    let metadata: Readonly<Record<string, string>> | null;
    try {
      metadata = await port.readMetadata(payment);
    } catch {
      throw new Hh1SinkUnresolved("stripe", "witness");
    }
    const value = metadata?.[HH1_ANCHOR_KEY];
    if (!value) { unanchored.push(payment); continue; }
    const anchor = parseAnchor(value);
    if (anchor === null || anchor.environment !== environment) { invalid.push(payment); continue; }
    if (anchor.epoch !== epoch) continue;
    witnesses.push({ source: `stripe:${payment}`, rank: anchor.rank, digest: anchor.digest });
  }
  return { witnesses, invalid, unanchored };
}

function derivedId(label: string, environment: string, orderId: string): string {
  const h = createHash("sha256").update(`heritage-hh1-stripe-v1:${label}:${environment}:${orderId}`, "utf8").digest("hex");
  // Forme UUID (version 8, variante RFC 9562) : accepté par le type uuid et par opaqueId.
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * Identifiants HH1 d'une commande Stripe Direct, dérivés et donc STABLES :
 * le webhook, le retour navigateur et le rapprochement désignent la même
 * opération HH1, que l'autorité décide une seule fois (I1). Aucun de ces
 * chemins ne peut créer une seconde attribution pour la même commande.
 */
export function stripeDirectIds(environment: string, orderId: string): { operationId: string; authorizationId: string; rightId: string } {
  if (!/^[a-z0-9-]{1,32}$/.test(environment) || !opaqueId.test(orderId)) throw new Error("Invalid HH1 Stripe order");
  return {
    operationId: derivedId("operation", environment, orderId),
    authorizationId: derivedId("authorization", environment, orderId),
    rightId: derivedId("right", environment, orderId),
  };
}

/**
 * Seul point d'entrée prévu au raccordement : ancre la décision de la commande
 * `orderId` sur son paiement. Refuse toute décision qui n'est pas celle de
 * l'opération dérivée de cette commande, dans cet environnement : la valeur
 * écrite est ainsi unique par commande (voir l'en-tête).
 */
export async function anchorOrderDecision(port: Hh1StripeAnchorPort, payment: string, entry: Signed<Decision>,
  order: { environment: string; orderId: string }): Promise<"stored" | "exists-identical" | "conflict"> {
  const { operationId } = stripeDirectIds(order.environment, order.orderId);
  if (entry.value.environment !== order.environment || entry.value.operationId !== operationId) {
    throw new Error("HH1 decision does not belong to this order");
  }
  return anchorDecision(port, payment, entry);
}

/**
 * Clé d'idempotence Stripe d'une écriture d'ancrage : rejouer la même
 * requête ne produit qu'une écriture. Elle ne protège PAS contre deux
 * requêtes de valeurs différentes (voir l'en-tête).
 */
export function anchorIdempotencyKey(payment: string, entry: Signed<Decision>): string {
  return `hh1-anchor-${createHash("sha256").update(`${payment}:${anchorValue(entry.value)}`, "utf8").digest("hex").slice(0, 48)}`;
}

export type AnchorBinding =
  /** L'ancrage désigne une décision ACCEPTÉE de l'opération dérivée de CETTE commande. */
  | "bound"
  /** Ancrage illisible, d'un autre environnement, d'une autre décision ou d'une autre commande : alerte P1. */
  | "misbound"
  /** Aucune copie ne couvre encore le rang désigné : trou ou retard, tranché par la continuité (mode sûr). */
  | "unverifiable";

/**
 * Réserve de concurrence de l'ancrage (complément Chef 10, §1) : Stripe
 * n'offrant aucune écriture conditionnelle, un ancrage écrasé ne peut être
 * EMPÊCHÉ ; il doit être DÉTECTÉ. La continuité vérifie déjà que le témoin
 * correspond à la copie de son rang ; ce contrôle ajoute la LIAISON à la
 * commande : la décision désignée doit être celle de l'opération dérivée de
 * la commande payée (stripeDirectIds), acceptée, dans le même environnement.
 * Un paiement portant l'ancrage d'une autre commande (rang réemployé,
 * écrasement concurrent, falsification) est « misbound », jamais une preuve.
 * `entryAtRank` : décision copiée au rang (époque, rang) désigné, ou null.
 */
export function anchorBinding(value: string | undefined, entryAtRank: Signed<Decision> | null,
  order: { environment: string; orderId: string }): AnchorBinding {
  const anchor = value ? parseAnchor(value) : null;
  if (anchor === null || anchor.environment !== order.environment) return "misbound";
  if (entryAtRank === null) return "unverifiable";
  const decision = entryAtRank.value;
  if (decision.epoch !== anchor.epoch || decision.rank !== anchor.rank) {
    throw new Error("HH1 anchor binding checked against the wrong rank");
  }
  if (digest(canonical(decision)) !== anchor.digest) return "misbound";
  const { operationId } = stripeDirectIds(order.environment, order.orderId);
  return decision.environment === order.environment && decision.operationId === operationId && decision.accepted === true
    ? "bound" : "misbound";
}
