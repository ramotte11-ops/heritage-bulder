import { beforeEach, describe, expect, it, vi } from "vitest";
import { postgrest, type Row } from "@/lib/adapters/supabase/postgrest.test-support";

const { requireAdminForRequest, createServiceRoleSupabaseClient } = vi.hoisted(() => ({
  requireAdminForRequest: vi.fn(),
  createServiceRoleSupabaseClient: vi.fn(),
}));
vi.mock("./admin-session", () => ({ requireAdminForRequest }));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient }));

const { loadAdminDashboard } = await import("./dashboard-session");

const NOW = new Date("2026-12-24T12:00:00Z");

function memorialRow(index: number, overrides: Row = {}): Row {
  return {
    id: `m${index}`, entitlement_id: `e${index}`, skin_id: "intemporel", status: "draft", access_level: "avis",
    free_public_until: null, first_published_at: null, created_at: "2026-01-01T00:00:00Z",
    complete_until: null, complete_pending_publication: false, voluntarily_withdrawn_at: null,
    permanently_deleted_at: null, conversion_kept_private_at: null, free_draft_recovery_until: null, ...overrides,
  };
}
const right = (id: string, minutesAgo: number, overrides: Row = {}): Row => ({
  id, status: "redeemed", access_level: "complet",
  redeemed_at: new Date(NOW.getTime() - minutesAgo * 60_000).toISOString(), ...overrides,
});

function database(...args: Parameters<typeof postgrest>) {
  const { client, reads } = postgrest(...args);
  createServiceRoleSupabaseClient.mockReturnValue(client);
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

  it("counts every active memorial once in each breakdown, and transfers none of them", async () => {
    const online = { status: "published", first_published_at: "2026-12-01T00:00:00Z", free_public_until: "2027-01-01T00:00:00Z" };
    const reads = database({
      memorials: [
        ...Array.from({ length: 1500 }, (_, index) => memorialRow(index)),
        memorialRow(2000, online),
        memorialRow(2001, { ...online, voluntarily_withdrawn_at: "2026-12-02T00:00:00Z" }),
        memorialRow(2002, { access_level: "complet", skin_id: "epure" }),
        memorialRow(2003, { skin_id: "musulman" }),
        memorialRow(2004, { status: "archived", permanently_deleted_at: "2026-12-20T00:00:00Z" }),
      ],
    });

    expect((await load()).counters).toEqual({
      status: "ready",
      value: {
        total: 1504,
        level: { free: 1503, premium: 1, unknown: 0 },
        publication: { online: 1, inPreparation: 1502, offline: 1, unknown: 0 },
        collection: { intemporel: 1502, epure: 1, other: 1 },
      },
    });
    for (const read of reads) expect(read.rows).toBeLessThanOrEqual(10);
  });

  it("reads administrative columns only", async () => {
    const reads = database({ memorials: [memorialRow(1)] });
    await load();

    expect(new Set(reads.map((read) => read.table))).toEqual(new Set(["memorials", "entitlements"]));
    for (const { params } of reads) {
      expect(params.get("select")).not.toMatch(/\*|content|email|owner|slug|hash|external_order/);
    }
  });

  it("tolerates a database without the later columns", async () => {
    const row = memorialRow(1);
    for (const column of ["conversion_kept_private_at", "permanently_deleted_at", "free_draft_recovery_until"]) delete row[column];
    database({ memorials: [row], entitlements: [right("e1", 1)] });
    const { counters, activity } = await load();

    expect(counters).toMatchObject({ status: "ready", value: { total: 1, publication: { inPreparation: 1 } } });
    expect(activity).toMatchObject({ status: "ready", value: [{ type: "activated" }, { type: "created" }] });
  });

  it("keeps creation, first publication and Premium activation apart, without deleted memorials", async () => {
    database({
      memorials: [
        memorialRow(1, { created_at: "2026-12-10T00:00:00Z", first_published_at: "2026-12-12T00:00:00Z" }),
        ...Array.from({ length: 12 }, (_, index) =>
          memorialRow(10 + index, {
            status: "archived", permanently_deleted_at: "2026-12-20T00:00:00Z", created_at: "2026-12-19T00:00:00Z",
          })),
      ],
      entitlements: [
        ...Array.from({ length: 12 }, (_, index) => right(`e${10 + index}`, index)),
        right("e1", 60),
        // Consumed on a conversion: no memorial of its own.
        right("conversion", 90),
        // A free tribute's technical right is not an activation.
        right("free", 0, { access_level: "avis" }),
        right("unused", 0, { status: "available", redeemed_at: null }),
      ],
    });
    const { activity } = await load();
    if (activity.status !== "ready") throw new Error("expected events");

    expect(activity.value.map(({ type, reference }) => [type, reference.kind, reference.id])).toEqual([
      ["activated", "entitlementId", "e1"],
      ["activated", "entitlementId", "conversion"],
      ["published", "memorialId", "m1"],
      ["created", "memorialId", "m1"],
    ]);
  });

  it("tells a missing source from a failed read, and never shows either as zero", async () => {
    database({}, { memorials: { code: "42501", message: "permission denied" } });
    expect(await load()).toMatchObject({ counters: { status: "unavailable" }, activity: { status: "unavailable" } });

    database({}, { memorials: { code: "57014", message: "timeout" } });
    expect(await load()).toMatchObject({ counters: { status: "error" }, activity: { status: "error" } });
  });

  it("keeps the counters when only the activity fails", async () => {
    database({ memorials: [memorialRow(1)] }, { entitlements: { message: "network" } });

    expect(await load()).toMatchObject({
      counters: { status: "ready", value: { total: 1 } }, activity: { status: "error" },
    });
  });
});
