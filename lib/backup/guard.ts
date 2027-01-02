// COR-03 — Garde-fous : aucun outil de sauvegarde ne vise la production par
// défaut, et aucun ne peut y RESTAURER, quel que soit le réglage.
import { FORBIDDEN_PROJECTS } from "@/lib/premium-journal/restore-rehearsal";

/** Site Netlify de production : ses registres ne sont jamais une destination. */
export const PRODUCTION_SITE = "1a37a8ff-e8ca-4bf5-bb42-573319239635";

const LOCAL = new Set(["127.0.0.1", "localhost", "[::1]"]);
const PROJECT = /^[a-z]{20}$/;

/** Projet désigné par une adresse : API, connexion directe ou pooler (l'identifiant y est dans le nom d'utilisateur). */
export function projectOf(address: string): string {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new Error("sauvegarde : adresse illisible");
  }
  if (LOCAL.has(url.hostname)) return "local";
  const ref = /^(?:db\.)?([a-z]{20})\.supabase\.co$/.exec(url.hostname)?.[1]
    ?? (/\.pooler\.supabase\.com$/.test(url.hostname) ? /\.([a-z]{20})$/.exec(decodeURIComponent(url.username))?.[1] : undefined);
  if (!ref) throw new Error("sauvegarde : adresse inconnue (base locale ou projet Supabase attendus). Rien n'a été fait.");
  if (/^postgres(ql)?:$/.test(url.protocol) && url.searchParams.get("sslmode") !== "verify-full") {
    throw new Error("sauvegarde : sslmode=verify-full est exigé hors du poste local. Rien n'a été fait.");
  }
  return ref;
}

const forbidden = (ref: string): string | undefined => (FORBIDDEN_PROJECTS as Record<string, string>)[ref];

function single(addresses: readonly string[]): string {
  const refs = new Set(addresses.map(projectOf));
  if (refs.size !== 1) throw new Error("sauvegarde : base et fichiers n'appartiennent pas au même projet. Rien n'a été fait.");
  return [...refs][0];
}

/**
 * Source d'une sauvegarde (lecture seule). Un projet hébergé doit être nommé
 * dans `opened` ; la production ne s'ouvre donc que par un réglage explicite,
 * posé à la mise en service.
 */
export function allowedSource(addresses: readonly string[], opened: string | undefined): string {
  const ref = single(addresses);
  if (ref !== "local" && (opened === undefined || opened !== ref)) {
    throw new Error(`sauvegarde : ${forbidden(ref) ?? "ce projet"} n'est pas ouvert(e) à la sauvegarde. Rien n'a été lu.`);
  }
  return ref;
}

/** Destination d'une restauration : jamais la production ni le projet historique. Aucun réglage ne lève ce refus. */
export function allowedTarget(addresses: readonly string[], named: string | undefined): string {
  const ref = single(addresses);
  const reason = forbidden(ref);
  if (reason) throw new Error(`restauration : cette adresse est ${reason}. Refus définitif, rien n'a été fait.`);
  if (ref !== "local" && (!PROJECT.test(named ?? "") || named !== ref)) {
    throw new Error("restauration : nommer le projet de destination pour confirmer. Rien n'a été fait.");
  }
  return ref;
}

export function allowedRegisterTarget(siteID: string): string {
  if (siteID === PRODUCTION_SITE) throw new Error("restauration : ce site est la production. Refus définitif, rien n'a été fait.");
  return siteID;
}
