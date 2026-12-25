import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { maintenanceStatus } from "./maintenance-status";

const { requireAdminForRequest, readAdminMaintenanceStatus, probes } = vi.hoisted(() => ({
  requireAdminForRequest: vi.fn(),
  readAdminMaintenanceStatus: vi.fn(),
  probes: { isOfficialSupabase: vi.fn(), probeSite: vi.fn(), probeDatabase: vi.fn(), probeMedia: vi.fn(), probeVideo: vi.fn(), probePayment: vi.fn() },
}));
vi.mock("./admin-session", () => ({ requireAdminForRequest }));
vi.mock("./maintenance-status", async (original) => ({ ...(await original<object>()), readAdminMaintenanceStatus }));
vi.mock("./services-probes", () => probes);

const PROBES = [probes.probeSite, probes.probeDatabase, probes.probeMedia, probes.probeVideo, probes.probePayment];
const green = { status: "green", explanation: "ok" };
let load: typeof import("./services-health-session").loadServicesHealth;

async function statuses(options?: { refresh: boolean }) {
  const outcome = await load(options);
  if (outcome.status !== "completed") throw new Error("expected a snapshot");
  return Object.fromEntries(outcome.snapshot.services.map(({ id, status }) => [id, status]));
}

describe("loadServicesHealth", () => {
  beforeEach(async () => {
    vi.useFakeTimers({ now: new Date("2026-12-24T12:00:00Z") });
    vi.spyOn(console, "error").mockReset().mockImplementation(() => {});
    requireAdminForRequest.mockReset().mockResolvedValue({ status: "granted" });
    readAdminMaintenanceStatus.mockReset().mockResolvedValue(maintenanceStatus({ observedAt: "2026-12-24T12:00:00Z", recovery: "open" }));
    probes.isOfficialSupabase.mockReset().mockReturnValue(true);
    for (const probe of PROBES) probe.mockReset().mockResolvedValue(green);
    // A new server instance: nothing kept.
    vi.resetModules();
    ({ loadServicesHealth: load } = await import("./services-health-session"));
  });
  afterEach(() => { vi.useRealTimers(); });

  it("checks nothing for a refused caller, even when a result is already kept", async () => {
    await statuses();
    requireAdminForRequest.mockResolvedValue({ status: "denied" });

    expect(await load()).toEqual({ status: "denied" });
    expect(await load({ refresh: true })).toEqual({ status: "denied" });
    for (const probe of PROBES) expect(probe).toHaveBeenCalledTimes(1);
  });

  it("never turns the unknown backups green because everything else is", async () => {
    expect(await statuses()).toEqual({
      site: "green", database: "green", media: "green", video: "green", payment: "green", backups: "grey", register: "grey",
    });
  });

  it("reuses a result for ten minutes, and lets the button check again after thirty seconds", async () => {
    await statuses();
    await statuses();
    vi.advanceTimersByTime(29_000);
    await statuses({ refresh: true });
    expect(probes.probeSite).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(2_000);
    await statuses({ refresh: true });
    expect(probes.probeSite).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(601_000);
    await statuses();
    expect(probes.probeSite).toHaveBeenCalledTimes(3);
  });

  it("shares one series of checks between simultaneous requests", async () => {
    await Promise.all([statuses(), statuses(), statuses({ refresh: true })]);
    expect(probes.probeSite).toHaveBeenCalledTimes(1);
  });

  it("asks nothing to a database that is not the official one", async () => {
    probes.isOfficialSupabase.mockReturnValue(false);

    expect(await statuses()).toMatchObject({ site: "green", database: "grey", media: "grey", backups: "grey", register: "grey" });
    expect(probes.probeDatabase).not.toHaveBeenCalled();
    expect(probes.probeMedia).not.toHaveBeenCalled();
    expect(readAdminMaintenanceStatus).not.toHaveBeenCalled();
  });

  it("does not wait for a register that never answers", async () => {
    readAdminMaintenanceStatus.mockReturnValue(new Promise(() => {}));
    const result = statuses();
    await vi.advanceTimersByTimeAsync(8_000);
    expect(await result).toMatchObject({ database: "green", backups: "grey", register: "red" });
  });

  it("leaves a check that broke unverified, without hiding the others nor logging its message", async () => {
    probes.probeVideo.mockRejectedValue(new Error("secret"));
    readAdminMaintenanceStatus.mockRejectedValue(new Error("secret"));

    expect(await statuses()).toMatchObject({ site: "green", video: "grey", backups: "grey", register: "grey" });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("secret");
  });
});
