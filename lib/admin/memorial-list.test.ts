import { describe, expect, it } from "vitest";
import { countMemorials, type DashboardMemorial } from "./dashboard";
import {
  COLLECTION_FILTERS, LEVEL_FILTERS, listHref, PAGE_SIZE, pageOfMemorials, parseCriteria, STATUS_FILTERS,
  type MemorialListCriteria,
} from "./memorial-list";

const NOW = new Date("2026-12-24T12:00:00Z");
const ID = "cccccccc-cccc-4ccc-8ccc-000000000001";
const BASE: MemorialListCriteria = { tri: "recents", page: 1 };
const STATES = ["draft", "ready", "online", "withdrawn", "keptPrivate", "expired", "editing", "archived", "deleted", "unknown"] as const;

/** Every state × level × collection, some free drafts past recovery. */
const ALL: DashboardMemorial[] = STATES.flatMap((publicationState) =>
  (["avis", "complet"] as const).flatMap((accessLevel) =>
    ["intemporel", "epure", "musulman"].map((skin, index) => ({
      id: `${publicationState}-${accessLevel}-${skin}`, entitlementId: "e", accessLevel, skin, publicationState,
      freeDraftRecoveryUntil: index === 0 ? "2026-12-01T00:00:00Z" : null,
      createdAt: `2026-11-0${index + 1}T00:00:00Z`, firstPublishedAt: null, visibleUntil: null,
    })),
  ),
);
const list = (criteria: Partial<MemorialListCriteria>, memorials = ALL) =>
  pageOfMemorials(memorials, { ...BASE, ...criteria }, () => true, NOW);

describe("pageOfMemorials", () => {
  it("lists exactly what the dashboard counts, for every filter", () => {
    const counters = countMemorials(ALL, NOW);

    expect(list({}).count).toBe(counters.total);
    for (const [offre, bucket] of Object.entries(LEVEL_FILTERS)) {
      expect(list({ offre: offre as never }).count).toBe(counters.level[bucket]);
    }
    for (const [collection, bucket] of Object.entries(COLLECTION_FILTERS)) {
      expect(list({ collection: collection as never }).count).toBe(counters.collection[bucket]);
    }
    for (const [statut, bucket] of Object.entries(STATUS_FILTERS)) {
      expect(list({ statut: statut as never }).count).toBe(counters.publication[bucket]);
    }
  });

  it("combines filters, and never lists a deleted memorial", () => {
    const { items } = list({ offre: "premium", collection: "epure", statut: "en-ligne" });

    expect(items.map((item) => item.memorial.id)).toEqual(["online-complet-epure"]);
    expect(list({}).items.some((item) => item.memorial.publicationState === "deleted")).toBe(false);
  });

  it("pages without losing or repeating a memorial, even with equal dates", () => {
    const many = Array.from({ length: 2 * PAGE_SIZE + 3 }, (_, index) => ({ ...ALL[0], id: `m${index}` }));
    const pages = [1, 2, 3].map((page) => list({ page }, many));

    expect(pages.map((page) => page.items.length)).toEqual([PAGE_SIZE, PAGE_SIZE, 3]);
    expect(new Set(pages.flatMap((page) => page.items.map((item) => item.memorial.id))).size).toBe(many.length);
    // Past the end: the last page rather than an empty one.
    expect(list({ page: 99 }, many)).toMatchObject({ page: 3, pageCount: 3 });
  });

  it("sorts by creation, both ways", () => {
    const three = ALL.slice(0, 3);
    const skins = (tri: "recents" | "anciens") => list({ tri }, three).items.map((item) => item.memorial.skin);

    expect(skins("recents")).toEqual(["musulman", "epure", "intemporel"]);
    expect(skins("anciens")).toEqual(["intemporel", "epure", "musulman"]);
  });
});

describe("parseCriteria", () => {
  it("reads an empty form as no filter at all", () => {
    expect(parseCriteria({ q: " ", offre: "", collection: "", statut: "", tri: "recents" })).toEqual({
      status: "valid", criteria: BASE, search: null,
    });
  });

  it("accepts a full address or a full identifier only", () => {
    expect(parseCriteria({ q: " nom@example.test " })).toMatchObject({ search: { by: "email", email: "nom@example.test" } });
    expect(parseCriteria({ q: ID.toUpperCase() })).toMatchObject({ search: { by: "id", id: ID } });
    for (const q of ["nom", "%", "12345", ["a@example.test", "b@example.test"]]) {
      expect(parseCriteria({ q })).toEqual({ status: "invalid", reason: "search" });
    }
  });

  it("refuses an unknown filter instead of ignoring it", () => {
    for (const params of [{ offre: "avis" }, { statut: ["en-ligne", "hors-ligne"] }, { collection: "x" }, { tri: "x" }]) {
      expect(parseCriteria(params)).toEqual({ status: "invalid", reason: "filter" });
    }
  });

  it("falls back to the first page for a wrong page number", () => {
    for (const page of ["0", "-1", "x", "1e3", "99999999"]) {
      expect(parseCriteria({ page })).toMatchObject({ criteria: { page: 1 } });
    }
  });
});

it("keeps every criterion from one page to the next", () => {
  const params = { q: "a+b@example.test", offre: "gratuit", collection: "epure", statut: "hors-ligne", tri: "anciens" };
  const parsed = parseCriteria(params);
  if (parsed.status !== "valid") throw new Error("expected valid criteria");
  const url = new URL(listHref(parsed.criteria, 3), "https://example.test");

  expect(Object.fromEntries(url.searchParams)).toEqual({ ...params, page: "3" });
});
