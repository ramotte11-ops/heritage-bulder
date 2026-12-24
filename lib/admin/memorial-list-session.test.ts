import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireAdminForRequest, createServiceRoleSupabaseClient } = vi.hoisted(() => ({
  requireAdminForRequest: vi.fn(), createServiceRoleSupabaseClient: vi.fn(),
}));
vi.mock("./admin-session", () => ({ requireAdminForRequest }));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient }));

const { loadMemorialList } = await import("./memorial-list-session");

type Row = Record<string, unknown>;
const NOW = new Date("2026-12-24T12:00:00Z");
const CRITERIA = { tri: "recents", page: 1 } as const;

const owners: Row[] = ["a", "b"].map((id) => ({ id, email: `${id}@example.test`, auth_user_id: null }));
const memorials: Row[] = Array.from({ length: 30 }, (_, index) => ({
  id: `m${String(index).padStart(2, "0")}`, entitlement_id: `e${index}`, owner_id: index < 28 ? "a" : "b",
  skin_id: "epure", status: "published", access_level: "avis", first_published_at: "2026-12-01T00:00:00Z",
  free_public_until: "2027-01-01T00:00:00Z", created_at: new Date(Date.UTC(2026, 10, 1, index)).toISOString(),
}));

/** The PostgREST calls these reads make, over rows in memory. */
function database(failing?: string) {
  const reads: { table: string; columns: string; rows: number }[] = [];
  createServiceRoleSupabaseClient.mockReturnValue({
    from(table: string) {
      let rows = table === "owners" ? owners : memorials;
      let columns = "";
      const run = () => {
        reads.push({ table, columns, rows: rows.length });
        return table === failing ? { data: null, error: { code: "57014", message: "a@example.test" } } : { data: rows, error: null };
      };
      const filter = (keep: (row: Row) => boolean) => { rows = rows.filter(keep); return builder; };
      const builder = {
        select(value: string) { columns = value; return builder; },
        eq: (key: string, value: unknown) => filter((row) => row[key] === value),
        gt: (key: string, value: string) => filter((row) => String(row[key]) > value),
        in: (key: string, values: unknown[]) => filter((row) => values.includes(row[key])),
        order: () => builder,
        limit: () => builder,
        returns: async () => run(),
        maybeSingle: async () => { const { data, error } = run(); return { data: data?.[0] ?? null, error }; },
      };
      return builder;
    },
  });
  return reads;
}

async function ready(...args: Parameters<typeof loadMemorialList>) {
  const outcome = await loadMemorialList(...args);
  if (outcome.status !== "ready") throw new Error(`expected a list, got ${outcome.status}`);
  return outcome.value;
}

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

  it("reads the owners of the requested page only, and no private column", async () => {
    const reads = database();
    const { items, count } = await ready({ ...CRITERIA, page: 2 }, null, NOW);

    expect(count).toBe(30);
    expect(items.map((item) => item.ownerEmail)).toEqual(Array(5).fill("a@example.test"));
    expect(reads.filter((read) => read.table === "owners")).toEqual([{ table: "owners", columns: "id, email", rows: 1 }]);
    for (const { columns } of reads) expect(columns).not.toMatch(/\*|content|slug|hash|external_order|auth_user/);
  });

  it("finds by exact address, by memorial and by right", async () => {
    database();
    const ids = async (search: Parameters<typeof loadMemorialList>[1]) =>
      (await ready(CRITERIA, search, NOW)).items.map((item) => item.memorial.id);

    expect(await ids({ by: "email", email: "B@example.test" })).toEqual(["m29", "m28"]);
    expect(await ids({ by: "email", email: "absent@example.test" })).toEqual([]);
    expect(await ids({ by: "id", id: "m03" })).toEqual(["m03"]);
    expect(await ids({ by: "id", id: "e3" })).toEqual(["m03"]);
  });

  it("reports a failed read as such, without logging the address", async () => {
    database("owners");

    expect(await loadMemorialList(CRITERIA, { by: "email", email: "a@example.test" }, NOW)).toEqual({ status: "error" });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("example.test");
  });
});
