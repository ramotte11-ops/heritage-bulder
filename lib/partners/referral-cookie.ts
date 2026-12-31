import { normalizePartnerCode } from "./offer";

/**
 * INFLUENCE-01 — le code d'un lien partenaire, gardé jusqu'à ce que l'hommage
 * soit enregistré. Cookie de même hôte, illisible par le navigateur, écrit
 * seulement quand la personne choisit d'utiliser la remise. Il ne contient
 * QUE le code public : ni identifiant de visiteur, ni date, ni origine ;
 * aucune visite n'est comptée. Ce n'est ni une preuve ni un droit : la base
 * revalide le code à chaque usage.
 */
export const REFERRAL_COOKIE = "heritage_partner_code";
export const referralCookieOptions = (secure: boolean) =>
  ({ httpOnly: true, secure, sameSite: "lax" as const, path: "/", maxAge: 30 * 24 * 60 * 60 });

export const referralCode = (value: unknown): string | null => normalizePartnerCode(value);
