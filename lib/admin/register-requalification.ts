import { requireAdminForRequest } from "./admin-session";
import { createServiceRoleSupabaseClient } from "../supabase/service-role-client";
import { heritageTrafficAllowed } from "../owner/deletion-recovery-gate";
import { deletionDigest, emptyDeletionDigest, openDeletionReceipt } from "../owner/deletion-ledger";
import { deletionRegisterConfiguration } from "../owner/deletion-register-configuration";
import { netlifyDeletionRegister } from "../owner/netlify-deletion-register";
import { historicalRegisterDigest, requalificationBlock } from "../owner/deletion-register-requalification";

/**
 * Chef 15, B3 — administrators only, read-only. The deployed runtime, which
 * already holds the receipt key, observes everything a requalification needs
 * and returns a SQL Editor script for Supabase B:
 * - correspondence with the historical qualification, proven by the existing
 *   status function with the digest recomputed from the deployed variables;
 * - the native digest, computed here: the key never leaves the runtime;
 * - the register itself, by strong reads through the native access: the
 *   confirmed head (authenticated with the key) and the absence of the next rank.
 * Observations are SQL comments. The executable part is either the guarded
 * official qualification or a refusal that changes nothing.
 */

interface RegisterStatus { qualified: boolean; rank: number; digest: string; frozen: boolean; pending: number }

function registerStatus(value: unknown): RegisterStatus | null {
  const row = value as Record<string, unknown> | null;
  if (!row) return null;
  const { qualified, rank, digest, frozen, pending } = row;
  if (typeof qualified !== "boolean" || typeof frozen !== "boolean" || typeof digest !== "string"
    || !/^[0-9a-f]{64}$/.test(digest) || typeof rank !== "number" || !Number.isSafeInteger(rank) || rank < 0
    || rank >= Number.MAX_SAFE_INTEGER || typeof pending !== "number" || !Number.isSafeInteger(pending) || pending < 0) {
    return null;
  }
  return { qualified, rank, digest, frozen, pending };
}

async function readStatus(epoch: string, digest: string): Promise<RegisterStatus | null> {
  try {
    const { data, error } = await createServiceRoleSupabaseClient().rpc("read_memorial_deletion_register_status_v1",
      { p_epoch: epoch, p_configuration: digest }).abortSignal(AbortSignal.timeout(3000));
    return error ? null : registerStatus(data);
  } catch {
    return null;
  }
}

function deployLabel(): string {
  const deploy = (globalThis as { Netlify?: { context?: { deploy?: { id?: unknown; context?: unknown; published?: unknown } } | null } })
    .Netlify?.context?.deploy;
  const id = typeof deploy?.id === "string" && /^[0-9a-f]{24}$/.test(deploy.id) ? deploy.id : "inconnu";
  const context = typeof deploy?.context === "string" && /^[a-z-]{1,32}$/.test(deploy.context) ? deploy.context : "inconnu";
  return `déploiement ${id}, contexte ${context}, publié : ${deploy?.published === true ? "oui" : "non"}`;
}

function script(observations: string[], executable: string): string {
  return [
    "-- HERITAGE — Chef 15 — B3 : requalification native du registre des suppressions",
    "-- Projet UNIQUE : nudqzbdfnjzlnyffllgs (Supabase B). L'adresse du navigateur doit contenir",
    "--   supabase.com/dashboard/project/nudqzbdfnjzlnyffllgs/ . Jamais pbgzyyqdbdrhgnkzmxyn.",
    `-- Généré le ${new Date().toISOString()} par le ${deployLabel()}.`,
    "-- Aucune valeur secrète. Coller la totalité dans SQL Editor, puis Run. Ne rien modifier.",
    "--",
    "-- Constats du déploiement (lecture seule) :",
    ...observations.map((line) => `--   ${line}`),
    "",
    executable,
  ].join("\n");
}

function refusal(observations: string[], reason: string): string {
  const literal = `STOP — ${reason} Rien n’est modifié. Prévenir le Chef 15.`.replaceAll("'", "''");
  return script(observations, `select '${literal}' as resultat;\n`);
}

export async function readAdminRegisterRequalification(): Promise<string | null> {
  if ((await requireAdminForRequest()).status !== "granted") return null;
  const seen: string[] = [];
  if (!heritageTrafficAllowed()) return refusal(seen, "reprise verrouillée.");
  const config = deletionRegisterConfiguration();
  if (!config) return refusal(seen, "configuration du registre incomplète.");
  const native = await readStatus(config.epoch, config.digest);
  if (!native) return refusal(seen, "état du registre illisible.");
  seen.push(`empreinte native : ${config.digest}`);
  seen.push(`registre : rang ${native.rank}, ${native.pending} fermeture(s) en attente, ${native.frozen ? "gelé" : "non gelé"}`);
  if (native.qualified) {
    seen.push("qualification native : déjà en place");
    return script(seen, `select case when configuration_digest = '${config.digest}' then 'OK — B3 : déjà qualifié en accès natif'
  else 'ECHEC — B3 : état inattendu, prévenir le Chef 15' end as resultat
from public.memorial_deletion_register where singleton;\n`);
  }
  const { HERITAGE_DELETION_RECEIPT_KEY: keyHex = "", HERITAGE_DELETION_BLOBS_TOKEN: token } = process.env;
  const historical = token && /^\S+$/.test(token)
    ? historicalRegisterDigest(config.epoch, config.site, keyHex, token) : null;
  const previous = historical ? await readStatus(config.epoch, historical) : null;
  if (historical && !previous) return refusal(seen, "état du registre illisible.");
  const matched = previous?.qualified === true;
  seen.push(`correspondance avec la configuration historique : ${!historical ? "indisponible (variable de l’ancien jeton absente)"
    : matched ? "OK" : "NON"}`);
  if (!historical || !matched) return refusal(seen, "la configuration historique n’est pas reproduite.");
  if (native.frozen) return refusal(seen, "registre gelé.");
  if (native.pending > 0) return refusal(seen, "une fermeture est en attente.");
  try {
    const register = netlifyDeletionRegister(process.env, AbortSignal.timeout(3500));
    if (native.rank === 0) {
      if (native.digest !== emptyDeletionDigest) return refusal(seen, "tête du registre incohérente.");
    } else {
      const envelope = await register.read(config.epoch, native.rank);
      if (envelope === null) return refusal(seen, `reçu du rang ${native.rank} absent.`);
      openDeletionReceipt(config.key, config.epoch, native.rank, envelope);
      if (deletionDigest(envelope) !== native.digest) return refusal(seen, `reçu du rang ${native.rank} divergent.`);
    }
    seen.push(`tête : vérifiée${native.rank === 0 ? " (rang 0)" : " (lecture forte, accès natif, clé authentifiée)"}`);
    if (await register.read(config.epoch, native.rank + 1) !== null) {
      return refusal(seen, `un reçu existe déjà au rang ${native.rank + 1}.`);
    }
    seen.push(`rang ${native.rank + 1} : absent (lecture forte, accès natif)`);
  } catch {
    return refusal(seen, "lecture native du registre impossible depuis ce déploiement.");
  }
  return script(seen, requalificationBlock({
    epoch: config.epoch, historical, native: config.digest, rank: native.rank, head: native.digest,
  }));
}
