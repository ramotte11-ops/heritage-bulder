// S1/S2 — Reprise et récupération du journal indépendant (contrat S2-A §7).
//
// Deux modes, aucune autre façon de réappliquer un droit :
//   - ROUTINE (étape « journal » de commerce-reconcile, fonctionnement
//     normal) : termine les réclamations, actions admin et intentions
//     interrompues, à l'horloge du moteur ; vérifie EN LECTURE les entrées
//     soldées (§5.2, §5.3) ; toute absence ou divergence est une anomalie,
//     jamais une réapplication datée.
//   - INCIDENT (procédure de restauration Chef 15, trafic suspendu par
//     `heritageTrafficAllowed`, registre des suppressions vérifié) : restitue
//     les droits et échéances journalisés à leur date d'origine, avec
//     l'identifiant d'incident. Un hommage des reçus de suppression n'est
//     jamais recréé, converti ni restitué : il est rapporté `deleted`.
// Aucun verrou applicatif : l'idempotence par opération et par référence du
// moteur rend sûres des passes successives ou concurrentes.
import { adminGrant, advanceMaintenance, journalGrant } from "./admin-actions";
import {
  advanceClaim, expectedMemorial, identityMatches, load, neutralization, type EngineDate, type EntitlementState, type KeyConsumptionDeps,
} from "./key-consumption";
import { inParallel } from "./bounded-work";
import { completeGift, giftEntry, sameGift } from "./gift-issue";
import {
  adminGrantReference, canonicalJson, createOnce, decodeGift, decodeGiftIntent, decodeGrant, decodeIntent, decodeTerm, encodeEntry, giftPath, grantPath, isJournalUuid,
  readStrong, sameInstant, sameTerm, utcDay, type KeyClaim, type PremiumTerm,
} from "./premium-journal";

export { journalGrant };

export type RecoveryMode =
  | { kind: "routine" }
  | { kind: "incident"; incident: string; deletedMemorials: ReadonlySet<string> };
type IncidentMode = RecoveryMode & { kind: "incident" };

export const routineRecovery: RecoveryMode = { kind: "routine" };

export type RecoveryReport = {
  /** Opérations interrompues menées à leur solde, avec leur nouvel état. */
  resumed: { path: string; status: string }[];
  /** Droits, actions admin et échéances absents du moteur et restitués (incident seulement). */
  restored: string[];
  /** Entrées concernant un hommage supprimé définitivement : information, rien n'est restitué. */
  deleted: string[];
  /** Incohérences : alerte P1 dans la file d'incidents du commerce, décision humaine. */
  anomalies: { path: string; reason: string }[];
  /** Entrées dont l'issue n'a pas pu être établie : reprises au passage suivant. */
  unresolved: string[];
};

const emptyReport = (): RecoveryReport => ({ resumed: [], restored: [], deleted: [], anomalies: [], unresolved: [] });

/** Jours UTC à parcourir, du plus récent au plus ancien. */
export function recentDays(now: Date, count: number): string[] {
  return Array.from({ length: count }, (_, i) => utcDay(new Date(now.getTime() - i * 86_400_000).toISOString()));
}

const isDeleted = (mode: RecoveryMode, memorialId: string) => mode.kind === "incident" && mode.deletedMemorials.has(memorialId);
const datedAt = (mode: IncidentMode, at: string): EngineDate => ({ at, incident: mode.incident });

function resumedWith(report: RecoveryReport, path: string, status: { status: string; reason?: string }) {
  report.resumed.push({ path, status: status.status });
  if (status.status === "anomaly") report.anomalies.push({ path, reason: status.reason ?? "anomaly" });
  if (status.status === "verifying") report.unresolved.push(path);
}

async function restoreTerm(deps: KeyConsumptionDeps, mode: RecoveryMode, path: string, memorialId: string,
  term: PremiumTerm | null, report: RecoveryReport): Promise<void> {
  if (mode.kind !== "incident" || term === null) return;
  const result = await deps.engine.restoreTerm(memorialId, term, mode.incident);
  if (result === "restored") report.restored.push(`${path}#term`);
  else if (result !== "already_equal") report.anomalies.push({ path, reason: `journaled term ${result} by the engine` });
}

/** Réapplique un remplacement ou une invalidation effacé, par la fonction admin existante (incident seulement). */
async function reapplyRekey(deps: KeyConsumptionDeps, mode: IncidentMode, entitlementId: string, adminUserId: string,
  state: EntitlementState, keyHash: string | null): Promise<string> {
  return deps.engine.mutateKey(entitlementId, adminUserId, state.activationKeyHash, keyHash, mode.incident);
}

async function recoverKey(deps: KeyConsumptionDeps, mode: RecoveryMode, path: string, report: RecoveryReport,
  pass: KeyPass | null): Promise<void> {
  const entitlementId = path.slice("key/".length);
  const loaded = await load(deps.store, entitlementId);
  if (loaded === "unresolved") { report.unresolved.push(path); return; }
  if (loaded === null) return; // index écrit, enregistrement jamais créé : rien n'a été consommé
  const { claim } = loaded;
  if (mode.kind === "incident" && keyPassOf(claim) !== pass) return; // traitée à son propre passage
  if (claim.state === "released" && claim.guard === undefined) return;
  if (claim.state === "anomaly") { report.anomalies.push({ path, reason: claim.reason }); return; }
  if (claim.state === "pending") {
    if (isDeleted(mode, expectedMemorial(claim.operationId, claim.request))) { report.deleted.push(path); return; }
    resumedWith(report, path, await advanceClaim(deps, loaded));
    return;
  }
  if (claim.state === "maintenance") { resumedWith(report, path, await advanceMaintenance(deps, loaded)); return; }

  const state = await deps.engine.readEntitlement(entitlementId);
  if (claim.state === "released") {
    // Garde héritée d'un remplacement : la clé en base doit être la clé remplaçante.
    const guard = claim.guard!;
    if (state === null || state.status !== "available" || state.activationKeyHash === guard.keyHash) return;
    if (mode.kind === "routine") {
      report.anomalies.push({ path, reason: "journaled key replacement absent in the engine" });
      return;
    }
    const outcome = await reapplyRekey(deps, mode, entitlementId, guard.adminUserId, state, guard.keyHash);
    if (outcome === "replaced" || outcome === "invalidated") report.restored.push(`${path}#guard`);
    else report.anomalies.push({ path, reason: `journaled key replacement not restored (${outcome})` });
    return;
  }
  if (claim.state === "consumed") {
    const { outcome } = claim;
    if (isDeleted(mode, outcome.memorialId) || state?.memorialPermanentlyDeletedAt) { report.deleted.push(path); return; }
    const present = state !== null && state.status === "redeemed" && state.memorialId === outcome.memorialId &&
      state.consumedAt !== null && sameInstant(state.consumedAt, outcome.at) &&
      (claim.legacy === true || state.consumptionOperationId === claim.operationId);
    if (!present) {
      // Une consommation antérieure au journal (export initial) n'a pas d'opération rejouable par le moteur.
      if (mode.kind === "routine" || claim.legacy === true) {
        report.anomalies.push({ path, reason: claim.legacy === true && mode.kind === "incident"
          ? "legacy consumption absent in the engine (manual restoration)"
          : "journaled consumption absent or different in the engine" });
        return;
      }
      // Une consommation faite avec une clé remplaçante exige d'abord le remplacement effacé.
      const guard = claim.guard;
      if (guard !== undefined && state?.status === "available" && state.activationKeyHash !== guard.keyHash) {
        const rekeyed = await reapplyRekey(deps, mode, entitlementId, guard.adminUserId, state, guard.keyHash);
        if (rekeyed !== "replaced" && rekeyed !== "invalidated") {
          report.anomalies.push({ path, reason: `journaled key replacement not restored (${rekeyed})` });
          return;
        }
      }
      const result = await deps.engine.consumeKey(claim.operationId, claim.request, datedAt(mode, outcome.at));
      if (result.kind !== "consumed" || !identityMatches(claim.operationId, claim.request, result) ||
          !sameInstant(result.at, outcome.at) || result.result !== outcome.result) {
        report.anomalies.push({ path, reason: `journaled consumption not restored (${result.kind})` });
        return;
      }
      report.restored.push(path);
    }
    await restoreTerm(deps, mode, path, outcome.memorialId, outcome.term, report);
    return;
  }
  // rekeyed / revoked : l'action admin doit être présente en base.
  const present = claim.state === "revoked" ? state?.status === "revoked"
    : state?.status === "available" && state.activationKeyHash === claim.keyHash;
  if (present) return;
  if (mode.kind === "routine" || state === null || state.status !== "available") {
    report.anomalies.push({ path, reason: `journaled admin action (${claim.state}) absent in the engine` });
    return;
  }
  const outcome = claim.state === "revoked"
    ? await deps.engine.revokeEntitlement(entitlementId, claim.adminUserId)
    : await reapplyRekey(deps, mode, entitlementId, claim.adminUserId, state, claim.keyHash);
  if (["revoked", "replaced", "invalidated"].includes(outcome)) report.restored.push(path);
  else report.anomalies.push({ path, reason: `journaled admin action not restored (${outcome})` });
}

/**
 * Cadeau Premium. Sans preuve d'émission : la demande est menée à son terme à
 * l'horloge du moteur (sa clé n'a jamais été remise ; elle se remplace). Avec
 * preuve : le cadeau doit exister à l'identique ; une restauration le recrée
 * avec ses dates d'origine, AVANT les actions et l'utilisation de sa clé.
 */
async function recoverGift(deps: KeyConsumptionDeps, mode: RecoveryMode, path: string, report: RecoveryReport): Promise<void> {
  const stored = await readStrong(deps.store, path);
  if (stored === null) return;
  const intent = decodeGiftIntent(stored.data);
  const proof = await readStrong(deps.store, giftPath(intent.giftId));
  if (proof === null) {
    const { status, ...rest } = await completeGift(deps, intent);
    resumedWith(report, path, { status, ...rest });
    return;
  }
  const entry = decodeGift(proof.data);
  let issued = await deps.engine.readGift(intent.giftId);
  if (issued === null && mode.kind === "incident") {
    const result = await deps.engine.issueGift(intent, entry.policyVersion, datedAt(mode, entry.at));
    if (result !== "conflict") {
      issued = result;
      report.restored.push(path);
    }
  }
  if (issued === null || !sameGift(intent, issued) || encodeEntry(giftEntry(issued)) !== encodeEntry(entry)) {
    report.anomalies.push({ path, reason: "journaled gift absent or different in the engine" });
  }
}

async function recoverGrant(deps: KeyConsumptionDeps, mode: RecoveryMode, path: string, report: RecoveryReport): Promise<void> {
  const stored = await readStrong(deps.store, path);
  if (stored === null) return; // index écrit, entrée jamais créée : la famille n'a pas été confirmée
  const grant = decodeGrant(stored.data);
  if (isDeleted(mode, grant.memorialId)) { report.deleted.push(path); return; }
  const event = await deps.engine.readAccessEvent(grant.source, grant.externalReference);
  // L'échéance peut avoir commencé après l'attribution (première publication) : comparée seulement si journalisée.
  const present = event !== null && event.memorialId === grant.memorialId && event.ownerId === grant.ownerId &&
    sameInstant(event.at, grant.at) && (grant.term === null || sameTerm(event.term, grant.term));
  if (!present) {
    if (mode.kind === "routine") {
      report.anomalies.push({ path, reason: "journaled grant absent or different in the engine" });
      return;
    }
    const result = await deps.engine.replayGrant({ source: grant.source, externalReference: grant.externalReference,
      memorialId: grant.memorialId, ownerId: grant.ownerId }, datedAt(mode, grant.at));
    if (result !== "applied") {
      report.anomalies.push({ path, reason: `journaled grant not restored (${result})` });
      return;
    }
    report.restored.push(path);
  }
  await restoreTerm(deps, mode, path, grant.memorialId, grant.term, report);
}

/** Intention admin sans entrée : rien n'a été confirmé, elle est rejouée à l'horloge du moteur (§6). */
async function recoverIntent(deps: KeyConsumptionDeps, mode: RecoveryMode, path: string, report: RecoveryReport): Promise<void> {
  const stored = await readStrong(deps.store, path);
  if (stored === null) return;
  const { adminOp, adminUserId, memorialId, ownerId, reason } = decodeIntent(stored.data);
  if (await neutralization(deps.store, adminOp) !== null) return;
  if (await readStrong(deps.store, grantPath("admin", adminGrantReference(adminOp))) !== null) return;
  if (isDeleted(mode, memorialId)) { report.deleted.push(path); return; }
  resumedWith(report, path, await adminGrant(deps, { adminOp, adminUserId, memorialId, ownerId, reason }));
}

/** Échéance d'origine : restituée en incident seulement (§5.5). */
async function recoverTermEntry(deps: KeyConsumptionDeps, mode: RecoveryMode, path: string, report: RecoveryReport): Promise<void> {
  if (mode.kind !== "incident") return;
  const stored = await readStrong(deps.store, path);
  if (stored === null) return;
  const { memorialId, term } = decodeTerm(stored.data);
  if (isDeleted(mode, memorialId)) { report.deleted.push(path); return; }
  await restoreTerm(deps, mode, path, memorialId, term, report);
}

/**
 * Restauration : l'ordre des preuves compte. Une clé RETENUE l'a été parce que
 * l'hommage était déjà Premium, et une demande INTERROMPUE n'a pas de date
 * prouvée. Rejouées avant un paiement ou une attribution, elles prendraient sa
 * place : elles passent donc après toutes les attributions, retenues en dernier.
 */
type KeyPass = "pending" | "held";
const latePasses: readonly KeyPass[] = ["pending", "held"];
const keyPassOf = (claim: KeyClaim): KeyPass | null => claim.state === "pending" ? "pending"
  : claim.state === "consumed" && claim.outcome.result === "held" ? "held" : null;

/** Traite une entrée du journal ; une erreur de lecture ou du moteur la laisse à reprendre. */
export async function recoverEntry(deps: KeyConsumptionDeps, mode: RecoveryMode, step: string, report: RecoveryReport): Promise<void> {
  const [path, pass = null] = step.split("#") as [string, KeyPass?];
  try {
    if (path.startsWith("gift-intent/")) await recoverGift(deps, mode, path, report);
    else if (path.startsWith("key/")) await recoverKey(deps, mode, path, report, pass);
    else if (path.startsWith("grant-intent/")) await recoverIntent(deps, mode, path, report);
    else if (path.startsWith("grant/")) await recoverGrant(deps, mode, path, report);
    else if (path.startsWith("term/")) await recoverTermEntry(deps, mode, path, report);
  } catch {
    report.unresolved.push(path);
  }
}

function dedupe(report: RecoveryReport): RecoveryReport {
  const unique = <T>(items: T[]) => [...new Map(items.map((item) => [canonicalJson(item), item])).values()];
  return { resumed: unique(report.resumed), restored: unique(report.restored), deleted: unique(report.deleted),
    anomalies: unique(report.anomalies), unresolved: unique(report.unresolved) };
}

/** Ordre de restitution : cadeaux émis, clés soldées, attributions, intentions, clés interrompues puis retenues, échéances. */
export const fullRecoveryPrefixes = ["gift-intent/", "key/", "grant/", "grant-intent/", "term/"] as const;
const rank = (path: string) => fullRecoveryPrefixes.findIndex((p) => path.startsWith(p));

/** Étapes d'une restauration, dans l'ordre ; les clés reviennent (`key/<id>#held`) après les attributions. */
function incidentSteps(paths: readonly string[]): string[] {
  const sorted = [...paths].sort(byPrefixOrder);
  const keys = sorted.filter((path) => path.startsWith("key/"));
  const terms = sorted.filter((path) => path.startsWith("term/"));
  return [...sorted.filter((path) => !path.startsWith("term/")),
    ...latePasses.flatMap((pass) => keys.map((path) => `${path}#${pass}`)), ...terms];
}
const byPrefixOrder = (a: string, b: string) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0);

/**
 * Un passage sur les index des `days` (contrat §7.1). L'index ne sert qu'à
 * RETROUVER les entrées ; chacune est relue en lecture forte.
 *
 * En routine, les entrées sont indépendantes (verrous et idempotence du
 * moteur) : elles sont traitées plusieurs à la fois. Une restauration garde
 * son ordre strict, une entrée après l'autre. Ce que `stop` interrompt est
 * rendu `unresolved`, jamais passé sous silence.
 */
export async function recoverJournal(deps: KeyConsumptionDeps, days: readonly string[], mode: RecoveryMode = routineRecovery,
  stop?: AbortSignal): Promise<RecoveryReport> {
  const report = emptyReport();
  const indexed: string[] = [];
  const unlisted = await inParallel(days, async (day) => {
    try {
      indexed.push(...(await deps.store.list({ prefix: `day/${day}/` })).blobs.map((b) => b.key));
    } catch {
      report.unresolved.push(`day/${day}/`);
    }
  }, stop);
  report.unresolved.push(...unlisted.map((day) => `day/${day}/`));

  const paths = new Set<string>();
  const unread = await inParallel(indexed, async (key) => {
    const [, , kind, id] = key.split("/");
    if (kind === "key") { paths.add(`key/${id}`); return; }
    // Une échéance n'a rien à reprendre en routine : c'est le balayage qui la compare à la base.
    if (kind === "term" && mode.kind === "routine") return;
    try {
      const target = (await readStrong(deps.store, key))?.data;
      if (target && rank(target) >= 0) paths.add(target);
    } catch {
      report.unresolved.push(key);
    }
  }, stop);
  report.unresolved.push(...unread);

  if (mode.kind === "incident") {
    for (const path of incidentSteps([...paths])) await recoverEntry(deps, mode, path, report);
  } else {
    report.unresolved.push(...await inParallel([...paths].sort(byPrefixOrder), (path) => recoverEntry(deps, mode, path, report), stop));
  }
  return dedupe(report);
}

export const recoveryPagePath = (incident: string, page: number) => `recovery/${incident}/page/${page}`;
export const recoveryReportPath = (incident: string) => `recovery/${incident}/report`;

export type FullRecoveryResult = { complete: boolean; pagesDone: number; report: RecoveryReport };

/**
 * Récupération EXHAUSTIVE après une restauration (§7.2) : tous les préfixes,
 * par pages, reprenable. Une page n'est marquée traitée
 * (`recovery/<incident>/page/<n>`, création seule) que si aucune de ses
 * entrées n'est restée incertaine ; une nouvelle passe reprend à la première
 * page non marquée. Chaque page archive son rapport ; la passe qui termine
 * archive le sien dans `recovery/<incident>/report`.
 */
export async function recoverJournalFull(deps: KeyConsumptionDeps, mode: IncidentMode, options: { pageSize?: number } = {}):
  Promise<FullRecoveryResult> {
  if (!isJournalUuid(mode.incident)) throw new Error("premium journal: recovery incident required");
  const pageSize = options.pageSize ?? 200;
  const report = emptyReport();
  const { store } = deps;
  let paths: string[] = [];
  try {
    for (const prefix of fullRecoveryPrefixes) paths.push(...(await store.list({ prefix })).blobs.map((b) => b.key));
    paths = incidentSteps(paths);
  } catch {
    report.unresolved.push("list");
    return { complete: false, pagesDone: 0, report };
  }
  let page = 0;
  let start = 0;
  try {
    for (let done = await readStrong(store, recoveryPagePath(mode.incident, 0)); done !== null;
      done = await readStrong(store, recoveryPagePath(mode.incident, page))) {
      start = paths.indexOf((JSON.parse(done.data) as { lastKey: string }).lastKey) + 1;
      page += 1;
    }
  } catch {
    report.unresolved.push(recoveryPagePath(mode.incident, page));
    return { complete: false, pagesDone: page, report };
  }
  for (let i = start; i < paths.length; i += pageSize) {
    const chunk = paths.slice(i, i + pageSize);
    const pageReport = emptyReport();
    for (const path of chunk) await recoverEntry(deps, mode, path, pageReport);
    for (const field of Object.keys(report) as (keyof RecoveryReport)[]) (report[field] as unknown[]).push(...pageReport[field]);
    if (pageReport.unresolved.length > 0) return { complete: false, pagesDone: page, report: dedupe(report) };
    // La page archive son propre rapport : rien n'est perdu quand une passe ultérieure termine.
    const marked = await createOnce(store, recoveryPagePath(mode.incident, page),
      canonicalJson({ lastKey: chunk[chunk.length - 1], entries: chunk.length, report: dedupe(pageReport) }))
      .catch(() => "unresolved" as const);
    if (marked !== "written") return { complete: false, pagesDone: page, report: dedupe(report) };
    page += 1;
  }
  const final = dedupe(report);
  await createOnce(store, recoveryReportPath(mode.incident), canonicalJson(final)).catch(() => "unresolved" as const);
  return { complete: true, pagesDone: page, report: final };
}
