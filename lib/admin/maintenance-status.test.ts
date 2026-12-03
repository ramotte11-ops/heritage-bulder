import { expect, it } from "vitest";
import { maintenanceStatus } from "./maintenance-status";

it("signale un verrou bloqué en rouge et des mesures indisponibles en gris", () => {
  const status = maintenanceStatus({ observedAt: "2026-01-01T18:00:00Z", recovery: "locked" });
  expect(status.restoration).toMatchObject({ status: "red", value: "blocked" });
  expect(status.reopening).toMatchObject({ status: "red", value: "locked" });
  expect(status.backups).toMatchObject({ status: "grey", value: null });
  expect(status.register).toMatchObject({ status: "grey", value: null });
  expect(status.deletions).toMatchObject({ status: "grey", value: null });
});
