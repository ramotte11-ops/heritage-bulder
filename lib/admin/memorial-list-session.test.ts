import { beforeEach, describe, expect, it, vi } from "vitest";
import { postgrest, type Row } from "@/lib/adapters/supabase/postgrest.test-support";
import type { MemorialListCriteria } from "./memorial-list";

const { requireAdminForRequest, createServiceRoleSupabaseClient } = vi.hoisted(() => ({
  requireAdminForRequest: vi.fn(), createServiceRoleSupabaseClient: vi.fn(),
}));
vi.mock("./admin-session", () => ({ requireAdminForRequest }));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient }));

const { loadMemorialList } = await import("./memorial-list-session");

const NOW = new Date("2026-12-24T12:00:00Z");
const CRITERIA: MemorialListCriteria = { tri: "recents", page: 1 };

const owners: Row[] = ["a", "b"].map((id) => ({ id, email: `${id}@example.test`, auth_user_id: null }));
/** m00…m59, equal creation dates two by two; the last two belong to b. */
const memorials: Row[] = Array.from({ length: 60 }, (_, index) => ({
  id: `m${String(index).padStart(2, "0")}`, entitlement_id: `e${index}`, owner_id: index < 58 ? "a" : "b",
  skin_id: index % 2 ? "epure" : "intemporel", status: "published", access_level: index % 3 ? "avis" : "complet",
  first_published_at: "2026-12-01T00:00:00Z", free_public_until: index < 30 ? "2027-01-01T00:00:00Z" : "2026-12-02T00:00:00Z",
  created_at: new Date(Date.UTC(2026, 10, 1, Math.floor(index / 2))).toISOString(),
  complete_until: null, complete_pending_publication: false, voluntarily_withdrawn_at: null,
  permanently_deleted_at: null, conversion_kept_private_at: null, free_draft_recovery_until: null,
}));

function database(rows = memorials, failures?: Parameters<typeof postgrest>[1]) {
  const { client, reads } = postgrest({ memorials: rows, owners }, failures);
  createServiceRoleSupabaseClient.mockReturnValue(client);
  return reads;
}

async function ready(criteria: Partial<MemorialListCriteria>, search: Parameters<typeof loadMemorialList>[1] = null) {
  const outcome = await loadMemorialList({ ...CRITERIA, ...criteria }, search, NOW);
  if (outcome.status !== "ready") throw new Error(`expected a list, got ${outcome.status}`);
  return outcome.value;
}
const ids = ({ items }: Awaited<ReturnType<typeof ready>>) => items.map((item) => item.memorial.id);

describe("loadMemorialList", () => {
  beforeEach(() => {
    requireAdminForRequest.mockReset().mockResolvedValue({ status: "granted" });
    createServiceRoleSupabaseClient.mockReset();
    vi.spyOn(console, "error").mockReset().mockImplementation(() => {});
  });

  it("builds no privileged client for a refused caller", async () => {
    requireAdminForRequest.mockResolvedValue({ status: "denied" });

    expect(await loadMemorialList(CRITERIA, null, NOW)).toEqual({ status: "denied" });
    expect(createServiceRoleSupabaseClient).not.toHaveBeenCalled();
  });

  it("transfers the requested page only, in one read, without any private column", async () => {
    const reads = database();
    const { items, count, pageCount } = await ready({});

    expect([items.length, count, pageCount]).toEqual([25, 60, 3]);
    expect(items[0].ownerEmail).toBe("b@example.test");
    expect(reads.map((read) => [read.table, read.rows])).toEqual([["memorials", 25]]);
    expect(reads[0].params.get("select")).not.toMatch(/\*|content|slug|hash|external_order|auth_user/);
  });

  it("pages without losing or repeating a memorial, even with equal dates", async () => {
    database();
    const pages = [await ready({ page: 1 }), await ready({ page: 2 }), await ready({ page: 3 })].map(ids);

    expect(pages.map((page) => page.length)).toEqual([25, 25, 10]);
    expect(new Set(pages.flat()).size).toBe(60);
    // Past the end: the last page rather than an error or an empty one.
    expect(await ready({ page: 99 })).toMatchObject({ page: 3, pageCount: 3, count: 60 });
  });

  it("sorts by creation, both ways", async () => {
    database();

    expect(ids(await ready({ tri: "recents" })).slice(0, 2)).toEqual(["m58", "m59"]);
    expect(ids(await ready({ tri: "anciens" })).slice(0, 2)).toEqual(["m00", "m01"]);
  });

  it("combines the filters, and never lists a deleted memorial", async () => {
    database([...memorials, { ...memorials[1], id: "deleted", status: "archived", permanently_deleted_at: "2026-12-20T00:00:00Z" }]);
    const { items, count } = await ready({ offre: "gratuit", collection: "epure", statut: "en-ligne" });

    // Free, odd and within the first thirty.
    expect(count).toBe(10);
    for (const item of items) expect(item).toMatchObject({ level: "free", collection: "epure", publication: "online" });
    expect((await ready({})).count).toBe(60);
  });

  it("finds by exact address, by memorial and by right", async () => {
    database();

    expect(ids(await ready({}, { by: "email", email: "B@example.test" }))).toEqual(["m58", "m59"]);
    expect(await ready({}, { by: "email", email: "absent@example.test" })).toMatchObject({ items: [], count: 0 });
    expect(ids(await ready({}, { by: "id", id: "m03" }))).toEqual(["m03"]);
    expect(ids(await ready({}, { by: "id", id: "e3" }))).toEqual(["m03"]);
  });

  it("reports a failed read as such, without logging the address", async () => {
    database(memorials, { owners: { code: "57014", message: "a@example.test" } });

    expect(await loadMemorialList(CRITERIA, { by: "email", email: "a@example.test" }, NOW)).toEqual({ status: "error" });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("example.test");
  });
});
