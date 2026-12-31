import { normalizePartnerCode } from "./offer";
import type { PartnerInput, PartnerSettingsInput } from "./types";

/** INFLUENCE-01 — lecture stricte des formulaires d'administration. Pur ; la base revérifie tout. */
type Form = Pick<FormData, "get" | "getAll">;

const text = (form: Form, name: string): string => {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
};

/** « 12,5 » ou « 12.5 » → 1250 points de base ; `null` hors de 0 à 100. */
export function basisPoints(value: string): number | null {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?\s*%?$/.exec(value.trim());
  if (!match) return null;
  const result = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return result <= 10_000 ? result : null;
}

/** « 1 234,56 € » → 123456 centimes ; `null` si ce n'est pas un montant. */
export function cents(value: string): number | null {
  const match = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(value.replace(/[\s\u00a0\u202f€]/g, ""));
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : null;
}

export const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const isDay = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

/**
 * SIRET : quatorze chiffres et clé de contrôle. Il écarte une faute de frappe,
 * il ne prouve pas que l'entreprise existe : la vérification reste humaine.
 * Les établissements de La Poste suivent une règle qui leur est propre.
 */
export function readSiret(value: string): string | null {
  const digits = value.replace(/[\s.\u00a0\u202f]/g, "");
  if (!/^\d{14}$/.test(digits)) return null;
  const plain = [...digits].reduce((sum, digit) => sum + Number(digit), 0);
  const luhn = [...digits].reduce((sum, digit, index) => {
    const value = Number(digit) * (index % 2 === 0 ? 2 : 1);
    return sum + (value > 9 ? value - 9 : value);
  }, 0);
  return luhn % 10 === 0 || (digits.startsWith("356000000") && plain % 5 === 0) ? digits : null;
}

export function readPartner(form: Form): PartnerInput | { problem: string } {
  const code = normalizePartnerCode(text(form, "code"));
  const discount = basisPoints(text(form, "discount"));
  const commission = basisPoints(text(form, "commission"));
  const profile = text(form, "profile_url");
  if (text(form, "display_name") === "") return { problem: "Indiquez le nom du partenaire." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text(form, "contact_email"))) return { problem: "Vérifiez l’adresse e-mail." };
  if (code === null) return { problem: "Le code doit contenir de 3 à 24 lettres sans accent, chiffres ou tirets." };
  if (discount === null || discount < 1) return { problem: "Vérifiez la remise : un pourcentage, par exemple 10 ou 12,5." };
  if (commission === null) return { problem: "Vérifiez la commission : un pourcentage, par exemple 20." };
  if (profile !== "" && !/^https:\/\/\S+$/.test(profile)) return { problem: "L’adresse du profil doit commencer par https://." };
  const french = text(form, "established_in_france") === "yes";
  const businessId = text(form, "business_id");
  const siret = french && businessId !== "" ? readSiret(businessId) : null;
  if (french && businessId !== "" && siret === null) return { problem: "Vérifiez le SIRET : quatorze chiffres, sans erreur de saisie." };
  const optional = (["legal_name", "billing_address", "internal_note"] as const)
    .flatMap((name) => (text(form, name) === "" ? [] : [[name, text(form, name)]]));
  return {
    display_name: text(form, "display_name"),
    contact_email: text(form, "contact_email").toLowerCase(),
    code,
    discount_basis_points: discount,
    commission_basis_points: commission,
    established_in_france: french,
    ...(businessId === "" ? {} : { business_id: siret ?? businessId }),
    ...(profile === "" ? {} : { profile_url: profile }),
    ...Object.fromEntries(optional),
  };
}

export function readSettings(form: Form): PartnerSettingsInput | null {
  const discount = basisPoints(text(form, "discount"));
  const commission = basisPoints(text(form, "commission"));
  const delay = text(form, "validation_delay_days");
  const referral = text(form, "referral_days");
  const threshold = cents(text(form, "payout_threshold"));
  if (threshold === null || threshold > 100_000) return null;
  if (discount === null || discount < 1 || commission === null || !/^\d{0,3}$/.test(delay) || !/^\d{1,3}$/.test(referral) || Number(referral) < 1 || Number(delay) > 365 || Number(referral) > 365) return null;
  return {
    default_discount_basis_points: discount,
    default_commission_basis_points: commission,
    validation_delay_days: delay === "" ? null : Number(delay),
    payout_threshold_cents: threshold,
    referral_days: Number(referral),
  };
}

export const saleIds = (form: Form): string[] => form.getAll("saleIds").filter((value): value is string => typeof value === "string" && UUID.test(value));
