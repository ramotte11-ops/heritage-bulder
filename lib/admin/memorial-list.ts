import { isValidEmail } from "@/lib/auth/validate-email";
import type { DashboardMemorial, MemorialBuckets } from "./dashboard";
import { isUuid } from "./support-search";

/**
 * Mission 12-C.2 — the memorial list, as pure functions: reading the
 * criteria from the URL and naming the buckets they stand for.
 *
 * A filter is one of the buckets the dashboard counts (`MemorialBuckets`),
 * so "En ligne" here lists exactly the memorials counted there.
 */
export const PAGE_SIZE = 25;

export const LEVEL_FILTERS = { gratuit: "free", premium: "premium" } as const;
export const COLLECTION_FILTERS = { intemporel: "intemporel", epure: "epure" } as const;
export const STATUS_FILTERS = {
  "en-preparation": "inPreparation",
  "en-ligne": "online",
  "hors-ligne": "offline",
} as const;
export const SORTS = ["recents", "anciens"] as const;

export type MemorialSearch = { by: "email"; email: string } | { by: "id"; id: string };

/** As written in the URL. `undefined`: no such filter. */
export interface MemorialListCriteria {
  q?: string;
  offre?: keyof typeof LEVEL_FILTERS;
  collection?: keyof typeof COLLECTION_FILTERS;
  statut?: keyof typeof STATUS_FILTERS;
  tri: (typeof SORTS)[number];
  page: number;
}

export type RawParams = Record<string, string | string[] | undefined>;

export type ParsedCriteria =
  | { status: "valid"; criteria: MemorialListCriteria; search: MemorialSearch | null }
  | { status: "invalid"; reason: "search" | "filter" };

const REFUSED = Symbol("refused");

/** Blank is "no filter", as the form submits it. Anything unknown is refused. */
function choice<T extends string>(raw: string | string[] | undefined, allowed: readonly T[]) {
  if (raw === undefined || raw === "") return undefined;
  return allowed.find((value) => value === raw) ?? REFUSED;
}

function parseSearch(raw: string): MemorialSearch | null {
  // Email first: the exact address, never a pattern — as in Support.
  if (isValidEmail(raw)) return { by: "email", email: raw };
  return isUuid(raw) ? { by: "id", id: raw.toLowerCase() } : null;
}

/**
 * An unknown filter is refused, never ignored: a list silently unfiltered
 * would be read as the filtered one. A wrong page number only falls back.
 */
export function parseCriteria(params: RawParams): ParsedCriteria {
  const offre = choice(params.offre, Object.keys(LEVEL_FILTERS) as (keyof typeof LEVEL_FILTERS)[]);
  const collection = choice(params.collection, Object.keys(COLLECTION_FILTERS) as (keyof typeof COLLECTION_FILTERS)[]);
  const statut = choice(params.statut, Object.keys(STATUS_FILTERS) as (keyof typeof STATUS_FILTERS)[]);
  const tri = choice(params.tri, SORTS);
  if (offre === REFUSED || collection === REFUSED || statut === REFUSED || tri === REFUSED) {
    return { status: "invalid", reason: "filter" };
  }

  if (Array.isArray(params.q)) return { status: "invalid", reason: "search" };
  const q = params.q?.trim() || undefined;
  const search = q ? parseSearch(q) : null;
  if (q && !search) return { status: "invalid", reason: "search" };

  const page = typeof params.page === "string" && /^[1-9]\d{0,5}$/.test(params.page) ? Number(params.page) : 1;
  return { status: "valid", criteria: { q, offre, collection, statut, tri: tri ?? "recents", page }, search };
}

export function hasFilters({ q, offre, collection, statut }: MemorialListCriteria): boolean {
  return Boolean(q || offre || collection || statut);
}

/** The address of one page of the same list. */
export function listHref(criteria: MemorialListCriteria, page: number): string {
  const params = new URLSearchParams();
  for (const key of ["q", "offre", "collection", "statut"] as const) {
    const value = criteria[key];
    if (value) params.set(key, value);
  }
  if (criteria.tri !== "recents") params.set("tri", criteria.tri);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return `/admin/hommages${query ? `?${query}` : ""}#resultats`;
}

export interface MemorialListItem extends MemorialBuckets {
  memorial: DashboardMemorial;
  ownerEmail: string | null;
}

export interface MemorialPage {
  items: MemorialListItem[];
  /** Matching memorials, on every page together. */
  count: number;
  page: number;
  pageCount: number;
}

/** The criteria as buckets, the terms the counters and the filters share. */
export function bucketsWanted({ offre, collection, statut }: MemorialListCriteria): Partial<MemorialBuckets> {
  return {
    level: offre && LEVEL_FILTERS[offre],
    collection: collection && COLLECTION_FILTERS[collection],
    publication: statut && STATUS_FILTERS[statut],
  };
}
