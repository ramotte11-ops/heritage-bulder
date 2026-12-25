import { describe, expect, it } from "vitest";
import { maintenanceStatus, type MaintenanceStatus } from "./maintenance-status";
import { backupsFinding, registerFinding, SERVICE_IDS, snapshotOf, worst, type Finding, type HealthStatus, type ServiceId } from "./services-health";

const AT = "2026-12-24T12:00:00.000Z";
const LATER = "2026-12-24T13:00:00.000Z";
const all = (status: HealthStatus) =>
  Object.fromEntries(SERVICE_IDS.map((id) => [id, { status, explanation: "x" }])) as Record<ServiceId, Finding>;
const maintenance = (input: Partial<Parameters<typeof maintenanceStatus>[0]> = {}) =>
  maintenanceStatus({ observedAt: AT, recovery: "open", ...input });

describe("worst", () => {
  it("never makes green out of nothing, nor out of something unverified", () => {
    expect(worst([])).toBe("grey");
    expect(worst(["green", "grey"])).toBe("grey");
    expect(worst(["grey", "orange", "green"])).toBe("orange");
    expect(worst(["orange", "red"])).toBe("red");
  });
});

describe("snapshotOf", () => {
  it("dates observations, and keeps the last real one when a check concludes nothing", () => {
    expect(snapshotOf(all("grey"), AT, null).services.map((s) => s.lastReliableAt)).toEqual(SERVICE_IDS.map(() => null));

    const first = snapshotOf(all("red"), AT, null);
    expect(snapshotOf(all("grey"), LATER, first).services[0]).toMatchObject({ status: "grey", lastReliableAt: AT });
    expect(snapshotOf(all("green"), LATER, first).services[0]).toMatchObject({ status: "green", lastReliableAt: LATER });
  });
});

describe("backupsFinding", () => {
  it("says that nothing is known, whatever the rest of the maintenance says", () => {
    expect(backupsFinding(maintenance().backups)).toMatchObject({ status: "grey", explanation: expect.stringContaining("ne peut pas vérifier") });
  });

  it("follows the maintenance diagnosis the day it exists", () => {
    const backups = { status: "orange", verifiedAt: AT, value: { lastSuccessfulAt: AT, availablePoints: 2 } } as const;
    expect(backupsFinding(maintenance({ backups }).backups).status).toBe("orange");
  });
});

describe("registerFinding", () => {
  const queue = {
    pending: 0, failures: 0, conflicts: 0, oldestPendingAt: null, lastAttemptAt: null, lastFailureAt: null,
    ordinaryCleanupRunning: 0, ordinaryCleanupUncertain: 0, oldestOrdinaryCleanupAt: null,
  };
  const register = (state: NonNullable<MaintenanceStatus["register"]["value"]>["state"], status: HealthStatus) =>
    ({ status, verifiedAt: AT, value: { state, confirmedRank: 3 } });

  it.each([
    ["head-read-verified", "green"], ["pending", "orange"], ["frozen", "orange"],
    ["unqualified", "red"], ["unavailable", "red"], ["divergent", "red"],
  ] as const)("keeps the colour the maintenance gave to %s", (state, status) => {
    const finding = registerFinding(maintenance({ register: register(state, status), registerQueue: queue }));
    expect(finding.status).toBe(status);
    expect(finding.explanation).toMatch(/^Le registre/);
  });

  it("shows a register left off as unchecked, never as broken, and a real anomaly all the same", () => {
    expect(registerFinding(maintenance({ register: register("unqualified", "red") }), false)).toMatchObject({ status: "grey", chosen: true });
    expect(registerFinding(maintenance({ register: register("divergent", "red") }), false).status).toBe("red");
    expect(registerFinding(maintenance({ register: register("frozen", "orange") }))).toMatchObject({ status: "orange", chosen: true });
    expect(registerFinding(maintenance({ register: register("frozen", "orange"), registerQueue: { ...queue, conflicts: 1 } })).chosen).toBeUndefined();
  });

  it("is not green while the queue holds an anomaly, and grey without any observation", () => {
    const green = register("head-read-verified", "green");
    expect(registerFinding(maintenance({ register: green, registerQueue: { ...queue, conflicts: 1 } })).status).toBe("red");
    expect(registerFinding(maintenance({ register: green, registerQueue: { ...queue, ordinaryCleanupRunning: 1 } })).status).toBe("orange");
    expect(registerFinding(maintenance()).status).toBe("grey");
  });
});
