import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireAdminForRequest, createServiceRoleSupabaseClient } = vi.hoisted(() => ({
  requireAdminForRequest: vi.fn(),
  createServiceRoleSupabaseClient: vi.fn(),
}));
vi.mock("./admin-session", () => ({ requireAdminForRequest }));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient }));

const { loadAdminDashboard } = await import("./dashboard-session");

const NOW = new Date("2026-12-24T12:00:00Z");
type Row = Record<string, unknown> & { id: string };
type Failure = { code?: string; message?: string };

function memorialRow(index: number, overrides: Record<string, unknown> = {}): Row {
  const suffix = String(index).padStart(4, "0");
  return {
    id: `m-${suffix}`, entitlement_id: `e-${suffix}`, skin_id: "intemporel", status: "draft",
    access_level: "avis", free_public_until: null, first_published_at: null,
    created_at: "2026-12-01T00:00:00Z", ...overrides,
  };
}

/** PostgREST in memory: filters, order and a server-side page cap. */
function database(options: {
  memorials?: Row[]; entitlements?: Row[]; cap?: number; absent?: string[];
  failures?: Record<string, Failure>;
}) {
  const reads: { table: string; columns: string; limit: number }[] = [];
  createServiceRoleSupabaseClient.mockReturnValue({
    from(table: "memorials" | "entitlements") {
      let rows = [...(options[table] ?? [])];
      let columns = "";
      let limit = Infinity;
      const builder = {
        select(value: string) { columns = value; return builder; },
        gt(key: string, value: string) { rows = rows.filter((row) => String(row[key]) > value); return builder; },
        eq(key: string, value: unknown) { rows = rows.filter((row) => row[key] === value); return builder; },
        not(key: string) { rows = rows.filter((row) => row[key] != null); return builder; },
        order(key: string, { ascending }: { ascending: boolean }) {
          rows.sort((a, b) => (String(a[key]) < String(b[key]) ? -1 : 1) * (ascending ? 1 : -1));
          return builder;
        },
        limit(value: number) { limit = value; return builder; },
        async returns() {
          reads.push({ table, columns, limit });
          const failure = options.failures?.[table];
          if (failure) return { data: null, error: failure };
          const missing = options.absent?.find((column) => columns.includes(column));
          if (missing) return { data: null, error: { code: "42703", message: `column memorials.${missing} does not exist` } };
          return { data: rows.slice(0, Math.min(limit, options.cap ?? Infinity)), error: null };
        },
      };
      return builder;
    },
  });
  return reads;
}

async function load() {
  const outcome = await loadAdminDashboard(NOW);
  if (outcome.status !== "completed") throw new Error("expected a dashboard");
  return outcome;
}

describe("loadAdminDashboard", () => {
  beforeEach(() => {
    requireAdminForRequest.mockReset().mockResolvedValue({ status: "granted" });
    createServiceRoleSupabaseClient.mockReset();
    vi.spyOn(console, "error").mockReset().mockImplementation(() => {});
  });

  it("builds no privileged client for a refused caller", async () => {
    requireAdminForRequest.mockResolvedValue({ status: "denied" });

    expect(await loadAdminDashboard(NOW)).toEqual({ status: "denied" });
    expect(createServiceRoleSupabaseClient).not.toHaveBeenCalled();
  });

  it("reports an empty database as real zeros", async () => {
    database({});
    const { counters, activity } = await load();

    expect(counters).toMatchObject({ status: "ready", value: { total: 0 } });
    expect(activity).toEqual({ status: "ready", value: [] });
  });

  it("counts everything even when the API caps its pages", async () => {
    database({ memorials: Array.from({ length: 25 }, (_, index) => memorialRow(index)), cap: 10 });

    expect((await load()).counters).toMatchObject({ value: { total: 25 } });
  });

  it("reads administrative columns only", async () => {
    const reads = database({ memorials: [memorialRow(1)] });
    await load();

    expect(new Set(reads.map((read) => read.table))).toEqual(new Set(["memorials", "entitlements"]));
    for (const { columns } of reads) {
      expect(columns).not.toMatch(/\*|content|email|owner|slug|hash|external_order/);
    }
  });

  it("tolerates absent lifecycle columns, and finds them absent only once", async () => {
    const reads = database({ memorials: [memorialRow(1)], absent: ["conversion_kept_private_at"] });

    expect((await load()).counters).toMatchObject({ status: "ready", value: { total: 1 } });
    expect(reads.filter((read) => read.columns.includes("conversion_kept_private_at"))).toHaveLength(1);
  });

  it("still finds ten activations behind those of deleted memorials", async () => {
    const memorials = Array.from({ length: 15 }, (_, index) =>
      memorialRow(index, {
        access_level: "complet", created_at: "2026-01-01T00:00:00Z",
        ...(index < 5 ? { status: "archived", permanently_deleted_at: "2026-12-20T00:00:00Z" } : {}),
      }));
    const right = (id: string, index: number, overrides = {}): Row => ({
      id, status: "redeemed", access_level: "complet",
      redeemed_at: new Date(NOW.getTime() - index * 60_000).toISOString(), ...overrides,
    });
    database({
      memorials,
      entitlements: [
        ...memorials.map((row, index) => right(String(row.entitlement_id), index)),
        // A free tribute's technical right is not an activation.
        right("free", 0, { access_level: "avis" }),
        right("unused", 0, { status: "available", redeemed_at: null }),
      ],
    });
    const { activity, counters } = await load();

    expect(counters).toMatchObject({ value: { total: 10 } });
    if (activity.status !== "ready") throw new Error("expected events");
    expect(activity.value.map((event) => event.reference.id)).toEqual(
      memorials.slice(5).map((row) => row.entitlement_id),
    );
  });

  it("tells a missing source from a failed read, and never shows either as zero", async () => {
    database({ failures: { memorials: { code: "42501", message: "permission denied" } } });
    expect(await load()).toMatchObject({ counters: { status: "unavailable" }, activity: { status: "unavailable" } });

    database({ failures: { memorials: { code: "57014", message: "timeout" } } });
    expect(await load()).toMatchObject({ counters: { status: "error" }, activity: { status: "error" } });
  });

  it("keeps the counters when only the activity fails", async () => {
    database({ memorials: [memorialRow(1)], failures: { entitlements: { message: "network" } } });

    expect(await load()).toMatchObject({
      counters: { status: "ready", value: { total: 1 } }, activity: { status: "error" },
    });
  });
});
