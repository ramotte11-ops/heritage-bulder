// T5-B2 — vague 2, lot B2.4. Spécification : docs/hh1-continuite.md.
//
// Détection et reconstruction de la chaîne HH1 à partir de copies
// redondantes (S1 Blobs, S2 Storage, S3 base) et d'ancrages externes
// (Stripe). Une copie n'est jamais une autorité : chaque enregistrement est
// vérifié (signature par la clé certifiée de l'époque, rang, chaînage,
// unicité d'opération, digest du reçu) avant d'être pris en compte.
//
// Exigence 5 : une reconstruction n'est autorisée que si sa complétude est
// DÉMONTRÉE. Toute autre situation (divergence, trou, ancrage ou témoin non
// couvert, rang annoncé non vérifiable) refuse sans écrire.
//
// Ce lot n'émet qu'un signal de mode sûr ; il ne touche jamais à la garde
// commerciale. Aucun runtime n'importe ce module en vague 2.
import { canonical, digest, type Decision, type Signed } from "./hh1-proof";

/**
 * Vague 3 — issue d'écriture ou de lecture inconnue sur un puits (réseau,
 * échéance, réponse perdue) : jamais un refus ni un conflit. La reprise
 * identique tranchera ; le message ne porte aucune valeur (W8).
 */
export class Hh1SinkUnresolved extends Error {
  constructor(sink: string, step: string) {
    super(`HH1 sink outcome unresolved at ${sink} ${step}`);
    this.name = "Hh1SinkUnresolved";
  }
}

/** Unité copiée : la décision signée et son reçu scellé (sans reçu, le rejeu échoue). */
export type Hh1Record = { decision: Signed<Decision>; receipt: string };

export interface Hh1Sink {
  /** Création seule : "conflict" si un autre enregistrement occupe déjà ce rang. */
  put(epoch: string, rank: number, record: string): Promise<"stored" | "exists-identical" | "conflict">;
  read(epoch: string, rank: number): Promise<string | null>;
  /** Rang le plus élevé annoncé (indicatif : la vérification parcourt aussi au-delà). */
  maxRank(epoch: string): Promise<number>;
  /** Finalisation propre au puits après reconstruction (S1 : index et tête gelée). */
  seal?(epoch: string, rank: number, lastDigest: string | null): Promise<void>;
}

/** Point fixe externe : ancrage Stripe, dernière coupe vérifiée par le contrôle planifié, coupe de confiance. */
export type Witness = { source: string; rank: number; digest: string | null };

/**
 * Vague 3 — témoin d'anti-retour : une décision que la projection a déjà
 * APPLIQUÉE (identifiant d'opération et digest de l'attestation signée,
 * `proof_digest`). Elle doit figurer dans la chaîne de l'époque vérifiée :
 * sinon la chaîne a perdu une décision dont un droit a pris effet (trou).
 * L'appelant ne fournit que les décisions de l'époque vérifiée.
 */
export type AppliedWitness = { operationId: string; attestation: string };
export type ContinuityOptions = { applied?: readonly AppliedWitness[] };

/** Vérification d'une décision signée : en production, Hh1KeyRing.assertDecision. */
export type Verifier = (entry: Signed<Decision>) => Decision;

export type Continuity =
  | { status: "ok"; rank: number; digest: string | null }
  | { status: "behind"; rank: number; digest: string | null; behind: { source: string; rank: number }[] }
  | { status: "gap"; missing: { source: string; ranks: number[] }[]; uncovered: Witness[]; unprovenApplied?: string[] }
  | { status: "divergent"; rank: number; sources: string[]; reason: string };

/** Le mode sûr est requis pour tout statut autre que `ok`. */
export const requiresSafeMode = (continuity: Continuity) => continuity.status !== "ok";

export function recordText(record: Hh1Record): string {
  return canonical(record);
}

type Scan = {
  source: string;
  /** Enregistrements valides consécutifs depuis le rang 1. */
  prefix: string[];
  /** Rang le plus élevé effectivement présent (valide ou non). */
  highest: number;
  missing: number[];
  invalid: { rank: number; reason: string } | null;
};

const PROBE_LIMIT = 100_000;

async function scan(epoch: string, source: string, sink: Hh1Sink, verify: Verifier): Promise<Scan> {
  const announced = await sink.maxRank(epoch);
  if (!Number.isSafeInteger(announced) || announced < 0) {
    return { source, prefix: [], highest: 0, missing: [], invalid: { rank: 0, reason: "invalid announced rank" } };
  }
  const result: Scan = { source, prefix: [], highest: 0, missing: [], invalid: null };
  const operations = new Set<string>();
  let previous: string | null = null;
  let contiguous = true;
  for (let rank = 1; rank <= PROBE_LIMIT; rank++) {
    const text = await sink.read(epoch, rank);
    if (text === null) {
      if (rank > announced) break;
      result.missing.push(rank);
      contiguous = false;
      continue;
    }
    result.highest = rank;
    if (isReceiptless(text)) {
      // Décision présente sans son reçu : le rejeu échouerait. C'est une perte (trou), pas une falsification.
      result.missing.push(rank);
      contiguous = false;
      continue;
    }
    if (!contiguous || result.invalid) continue;
    const reason = checkRecord(text, epoch, rank, previous, operations, verify);
    if (reason) { result.invalid = { rank, reason }; continue; }
    const record = JSON.parse(text) as Hh1Record;
    operations.add(record.decision.value.operationId);
    previous = digest(canonical(record.decision.value));
    result.prefix.push(text);
  }
  return result;
}

function isReceiptless(text: string): boolean {
  try { return (JSON.parse(text) as Hh1Record).receipt === ""; } catch { return false; }
}

/**
 * Vérifie un enregistrement à son rang : forme canonique, signature par la clé
 * certifiée, rang, chaînage, opération jamais vue (si `operations` est fourni),
 * digest du reçu. Rend la raison du rejet, ou null.
 */
export function verifyRecord(text: string, epoch: string, rank: number, previous: string | null, verify: Verifier,
  operations: Set<string> = new Set()): string | null {
  return checkRecord(text, epoch, rank, previous, operations, verify);
}

function checkRecord(text: string, epoch: string, rank: number, previous: string | null, operations: Set<string>,
  verify: Verifier): string | null {
  let record: Hh1Record;
  try {
    record = JSON.parse(text);
    if (canonical(record) !== text || typeof record.receipt !== "string") return "malformed record";
  } catch {
    return "malformed record";
  }
  let decision: Decision;
  try {
    decision = verify(record.decision);
  } catch {
    return "signature or key rejected";
  }
  if (decision.epoch !== epoch || decision.rank !== rank) return "rank or epoch mismatch";
  if (decision.previous !== previous) return "broken chaining";
  if (operations.has(decision.operationId)) return "operation decided twice";
  if (digest(record.receipt) !== decision.candidateDigest) return "receipt does not match the decision";
  return null;
}

type Analysis = { continuity: Continuity; scans: Scan[]; reference: string[] };

async function analyse(epoch: string, sources: Record<string, Hh1Sink>, witnesses: Witness[], verify: Verifier,
  options: ContinuityOptions = {}): Promise<Analysis> {
  const names = Object.keys(sources);
  if (names.length === 0) throw new Error("HH1 continuity needs at least one source");
  const scans = await Promise.all(names.map((name) => scan(epoch, name, sources[name], verify)));

  // 1. Divergence : enregistrement invalide, ou deux enregistrements valides différents au même rang.
  const invalid = scans.filter((s) => s.invalid);
  if (invalid.length) {
    const first = invalid.reduce((a, b) => (a.invalid!.rank <= b.invalid!.rank ? a : b));
    return { scans, reference: [], continuity: { status: "divergent", rank: first.invalid!.rank,
      sources: invalid.filter((s) => s.invalid!.rank === first.invalid!.rank).map((s) => s.source), reason: first.invalid!.reason } };
  }
  const longest = scans.reduce((a, b) => (b.prefix.length > a.prefix.length ? b : a));
  for (const s of scans) {
    const mismatch = s.prefix.findIndex((text, i) => text !== longest.prefix[i]);
    if (mismatch >= 0) {
      return { scans, reference: [], continuity: { status: "divergent", rank: mismatch + 1, sources: [s.source, longest.source],
        reason: "two valid records for one rank" } };
    }
  }
  const reference = longest.prefix;
  const rank = reference.length;
  const lastDigest = rank ? digest(canonical((JSON.parse(reference[rank - 1]) as Hh1Record).decision.value)) : null;

  // 2. Trou : rang manquant sous un rang présent, rang présent non vérifiable, ou témoin non couvert exactement.
  // Un rang annoncé (maxRank) mais absent est une perte, même en queue : il n'est pas « en retard », il manque.
  const missing = scans.filter((s) => s.missing.length || s.highest > s.prefix.length)
    .map((s) => ({ source: s.source, ranks: s.missing }));
  const digestAt = (r: number) => r === 0 ? null : digest(canonical((JSON.parse(reference[r - 1]) as Hh1Record).decision.value));
  const uncovered = witnesses.filter((w) => w.rank > rank || w.rank < 0 || digestAt(w.rank) !== w.digest);
  // Anti-retour : chaque décision appliquée par la projection doit être prouvée par la chaîne de référence.
  const attestations = new Map(reference.map((text) => {
    const { decision } = JSON.parse(text) as Hh1Record;
    return [decision.value.operationId, digest(canonical(decision))] as const;
  }));
  const unprovenApplied = (options.applied ?? []).filter((a) => attestations.get(a.operationId) !== a.attestation)
    .map((a) => a.operationId);
  if (missing.length || uncovered.length || unprovenApplied.length) {
    return { scans, reference, continuity: { status: "gap", missing, uncovered,
      ...(unprovenApplied.length ? { unprovenApplied } : {}) } };
  }

  // 3. En retard / conforme.
  const behind = scans.filter((s) => s.prefix.length < rank).map((s) => ({ source: s.source, rank: s.prefix.length }));
  return { scans, reference, continuity: behind.length
    ? { status: "behind", rank, digest: lastDigest, behind }
    : { status: "ok", rank, digest: lastDigest } };
}

/** Vérifie toutes les sources contre les témoins. Lecture seule. */
export async function checkContinuity(epoch: string, sources: Record<string, Hh1Sink>, witnesses: Witness[],
  verify: Verifier, options: ContinuityOptions = {}): Promise<Continuity> {
  return (await analyse(epoch, sources, witnesses, verify, options)).continuity;
}

export type RebuildResult =
  | { rebuilt: true; written: number; continuity: Continuity }
  | { rebuilt: false; reason: string; continuity: Continuity };

/**
 * Reconstruit `target` à partir des autres sources. Refuse sans écrire tant
 * que la complétude n'est pas démontrée : statut `behind` (sources
 * cohérentes, aucun trou, chaque rang annoncé vérifié, chaque témoin couvert
 * exactement) et au moins un témoin indépendant. Idempotent : une reprise
 * retrouve les rangs déjà écrits.
 */
export async function rebuild(epoch: string, target: string, sources: Record<string, Hh1Sink>, witnesses: Witness[],
  verify: Verifier, options: ContinuityOptions = {}): Promise<RebuildResult> {
  if (!(target in sources)) throw new Error("HH1 rebuild target is not a source");
  const before = await analyse(epoch, sources, witnesses, verify, options);
  const { continuity } = before;
  if (continuity.status === "ok") return { rebuilt: true, written: 0, continuity };
  if (continuity.status !== "behind") return { rebuilt: false, reason: `continuity ${continuity.status}`, continuity };
  if (witnesses.length === 0) {
    return { rebuilt: false, reason: "completeness not demonstrable without an independent witness", continuity };
  }
  // Le dernier rang doit être attesté par une source autre que la cible ET couvrir le témoin le plus récent.
  const others = before.scans.filter((s) => s.source !== target && s.prefix.length === continuity.rank);
  if (others.length === 0) return { rebuilt: false, reason: "no other source holds the full chain", continuity };
  const latest = Math.max(...witnesses.map((w) => w.rank));
  if (latest < 1) return { rebuilt: false, reason: "witnesses attest no decision", continuity };

  const start = before.scans.find((s) => s.source === target)!.prefix.length;
  let written = 0;
  for (let rank = start + 1; rank <= continuity.rank; rank++) {
    const outcome = await sources[target].put(epoch, rank, before.reference[rank - 1]);
    if (outcome === "conflict") {
      return { rebuilt: false, reason: `conflict at rank ${rank}`,
        continuity: await checkContinuity(epoch, sources, witnesses, verify, options) };
    }
    if (outcome === "stored") written++;
  }
  await sources[target].seal?.(epoch, continuity.rank, continuity.digest);
  const after = await checkContinuity(epoch, sources, witnesses, verify, options);
  const targetDone = after.status === "ok" || (after.status === "behind" && !after.behind.some((b) => b.source === target));
  return targetDone
    ? { rebuilt: true, written, continuity: after }
    : { rebuilt: false, reason: "post-rebuild verification failed", continuity: after };
}
