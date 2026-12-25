import type { AdminJson } from "@/lib/commerce/admin/admin-reads";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const unavailable = "Indisponible";
const dates = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Paris",
});
const numbers = new Intl.NumberFormat("fr-FR");
const centsPerUnit = BigInt(100);

function isRecord(value: unknown): value is AdminJson {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function record(value: unknown): AdminJson {
  return isRecord(value) ? value : {};
}

export function rows(value: unknown): AdminJson[] | null {
  return Array.isArray(value) && value.every(isRecord) ? value : null;
}

export function text(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

export function uuid(value: unknown): string | undefined {
  return typeof value === "string" && UUID.test(value) ? value : undefined;
}

export function reference(value: unknown): string | undefined {
  return typeof value === "string" && /^(?:CMD|PAY|INC)-[A-F0-9]{12}$/.test(value) ? value : undefined;
}

export function label(value: unknown, labels: Readonly<Record<string, string>>): string {
  return typeof value === "string" && Object.hasOwn(labels, value) ? labels[value] : unavailable;
}

export function date(value: unknown): string {
  const instant = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(instant) ? dates.format(instant) : unavailable;
}

function integer(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function count(value: unknown): string {
  return integer(value) ? numbers.format(value) : unavailable;
}

export function currencyCode(value: unknown): string | undefined {
  return typeof value === "string" && /^[a-z]{3}$/i.test(value) ? value.toUpperCase() : undefined;
}

export function money(value: unknown, currency: unknown): string {
  const code = currencyCode(currency);
  if (!integer(value) || !code) return unavailable;
  const cents = BigInt(value);
  return new Intl.NumberFormat("fr-FR", {
    style: "currency", currency: code, currencyDisplay: "code",
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).formatToParts(cents / centsPerUnit)
    .map(({ type, value: part }) => type === "fraction" ? String(cents % centsPerUnit).padStart(2, "0") : part)
    .join("");
}
