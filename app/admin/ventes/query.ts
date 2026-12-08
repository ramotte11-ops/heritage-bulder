import type { AdminPeriod, AdminPage } from "@/lib/commerce/admin/admin-reads";
import {
  financialState, grantState, incidentState, incidentType, paymentRole, paymentState, reconciliationState,
} from "./labels";

export type SearchParameters = Record<string, string | string[] | undefined>;
export type ListSection = "commandes" | "paiements" | "incidents";
type Filter = { name: string; label: string; options?: Readonly<Record<string, string>>; maxLength?: number };

export const filters: Record<ListSection, Filter[]> = {
  commandes: [
    { name: "reference", label: "Référence exacte", maxLength: 263 },
    { name: "paiement", label: "État du paiement", options: paymentState },
    { name: "premium", label: "Activation Premium", options: grantState },
    { name: "finance", label: "État financier", options: financialState },
    { name: "incident", label: "Incident ouvert", options: { oui: "Oui", non: "Non" } },
  ],
  paiements: [
    { name: "reference", label: "Référence exacte", maxLength: 263 },
    { name: "role", label: "Type d’encaissement", options: paymentRole },
    { name: "finance", label: "État financier", options: Object.fromEntries(Object.entries(financialState).filter(([key]) => key !== "none")) },
    { name: "devise", label: "Code devise (ex. EUR)", maxLength: 3 },
    { name: "rapprochement", label: "Rapprochement", options: reconciliationState },
  ],
  incidents: [
    { name: "reference", label: "Référence exacte", maxLength: 263 },
    { name: "nature", label: "Nature de l’incident", options: incidentType },
    { name: "priorite", label: "Priorité", options: { P1: "P1", P2: "P2", P3: "P3" } },
    { name: "etat", label: "État", options: incidentState },
  ],
};

const DAY = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function parseDay(value: string): number | null {
  if (!DATE.test(value)) return null;
  const time = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : null;
}

export type SalesQuery = {
  values: Record<string, string | undefined>;
  period: AdminPeriod;
  page: AdminPage;
};

export function salesQuery(
  parameters: SearchParameters,
  section?: ListSection,
  now = new Date(),
): SalesQuery | null {
  const values: Record<string, string | undefined> = {};
  const inputs: Filter[] = section ? filters[section] : [];
  const keys = ["du", "au", ...inputs.map(({ name }) => name), ...(section ? ["apres", "id"] : [])];
  for (const key of keys) {
    const value = parameters[key];
    if (Array.isArray(value)) return null;
    values[key] = value?.trim() || undefined;
  }
  for (const { name, options, maxLength } of inputs) {
    const value = values[name];
    if (value && ((options && !Object.hasOwn(options, value)) || (maxLength && value.length > maxLength))) return null;
  }
  if (!values.du && !values.au) {
    values.du = new Date(now.getTime() - 29 * DAY).toISOString().slice(0, 10);
    values.au = now.toISOString().slice(0, 10);
  }
  const start = parseDay(values.du ?? "");
  const end = parseDay(values.au ?? "");
  if (start === null || end === null || end < start || end - start >= 366 * DAY || values.au === "9999-12-31") return null;
  if (Boolean(values.apres) !== Boolean(values.id)) return null;

  return {
    values,
    period: { from: new Date(start).toISOString(), to: new Date(end + DAY).toISOString() },
    page: { limit: 20, cursor: values.apres && values.id ? { after: values.apres, afterId: values.id } : null },
  };
}

export function salesHref(path: string, query: SalesQuery, cursor?: { after: string; id: string }): string {
  const values = new URLSearchParams();
  for (const [key, value] of Object.entries(query.values)) {
    if (value && key !== "apres" && key !== "id") values.set(key, value);
  }
  if (cursor) {
    values.set("apres", cursor.after);
    values.set("id", cursor.id);
  }
  return path + "?" + values.toString();
}
