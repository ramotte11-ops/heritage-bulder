import { describe, expect, it } from "vitest";
import { listHref, parseCriteria } from "./memorial-list";

const ID = "cccccccc-cccc-4ccc-8ccc-000000000001";
const BASE = { tri: "recents", page: 1 };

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
