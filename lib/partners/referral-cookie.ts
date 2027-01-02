import { normalizePartnerCode } from "./offer";

/**
 * INFLUENCE-01 — le code d'un lien partenaire, gardé jusqu'à ce que l'hommage
 * soit enregistré. Cookie de même hôte, illisible par le navigateur, écrit
 * seulement quand la personne choisit d'utiliser la remise. Il ne contient
 * QUE le code public et son dernier jour (« CAMILLE10.2027-03-31 ») : ni
 * identifiant de visiteur, ni origine ; aucune visite n'est comptée. Ce n'est
 * ni une preuve ni un droit : la base revalide le code à chaque usage, et
 * borne elle-même le délai. Suivre de nouveau un lien remplace le précédent.
 */
export const REFERRAL_COOKIE = "heritage_partner_code";
const DAY = 24 * 60 * 60;
export const referralCookieOptions = (secure: boolean, days: number) =>
  ({ httpOnly: true, secure, sameSite: "lax" as const, path: "/", maxAge: days * DAY });

/** Le jour à Paris, `days` jours plus tard : dernier jour où le lien est retenu. */
export const referralValue = (code: string, days: number, now: number = Date.now()): string =>
  `${code}.${new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date(now + days * DAY * 1000))}`;

export function readReferral(value: unknown): { code: string; until: string } | null {
  const match = typeof value === "string" ? /^([^.]{3,24})\.(\d{4}-\d{2}-\d{2})$/.exec(value) : null;
  const code = match && normalizePartnerCode(match[1]);
  return match && code && !Number.isNaN(Date.parse(match[2]!)) ? { code, until: match[2]! } : null;
}
