import { normalizePartnerCode } from "./offer";
import type { PartnerInput, PartnerSettings } from "./types";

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
  const optional = (["legal_name", "business_id", "billing_address", "internal_note"] as const)
    .flatMap((name) => (text(form, name) === "" ? [] : [[name, text(form, name)]]));
  return {
    display_name: text(form, "display_name"),
    contact_email: text(form, "contact_email").toLowerCase(),
    code,
    discount_basis_points: discount,
    commission_basis_points: commission,
    ...(profile === "" ? {} : { profile_url: profile }),
    ...Object.fromEntries(optional),
  };
}

export function readSettings(form: Form): Omit<PartnerSettings, "max_discount_basis_points" | "vat_regimes"> | null {
  const discount = basisPoints(text(form, "discount"));
  const commission = basisPoints(text(form, "commission"));
  const delay = text(form, "validation_delay_days");
  const referral = text(form, "referral_days");
  if (discount === null || discount < 1 || commission === null || !/^\d{0,3}$/.test(delay) || !/^\d{1,3}$/.test(referral) || Number(referral) < 1 || Number(delay) > 365 || Number(referral) > 365) return null;
  return {
    default_discount_basis_points: discount,
    default_commission_basis_points: commission,
    validation_delay_days: delay === "" ? null : Number(delay),
    referral_days: Number(referral),
  };
}

export const saleIds = (form: Form): string[] => form.getAll("saleIds").filter((value): value is string => typeof value === "string" && UUID.test(value));
