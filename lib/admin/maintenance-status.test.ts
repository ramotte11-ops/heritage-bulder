import { expect, it, vi } from "vitest";
import { maintenanceStatus, observeDeletionRegister } from "./maintenance-status";
import { deletionDigest } from "../owner/deletion-ledger";

const observedAt = "2026-01-01T18:00:00Z";
const epoch = "82e76043-64c1-4909-b6d1-97d9c0f6f313";
const row = { pending: 0, purging: 0, purged: 5, anomalies: 0, registerFailures: 0, registerConflicts: 0, ordinaryCleanupRunning: 0, ordinaryCleanupUncertain: 0,
  qualified: true, frozen: false, rank: 5, digest: deletionDigest("fixture"), headSealed: false };

it("signale un verrou bloqué en rouge et des mesures indisponibles en gris", () => {
  const status = maintenanceStatus({ observedAt, recovery: "locked" });
  expect(status.restoration).toMatchObject({ status: "grey", value: null });
  expect(status.reopening).toMatchObject({ status: "red", value: "locked" });
  expect(status.backups).toMatchObject({ status: "grey", value: null });
  expect(status.register).toMatchObject({ status: "grey", value: null });
  expect(status.deletions).toMatchObject({ status: "grey", value: null });
});

it.each([[0, "orange"], [1, "red"]] as const)("signale les admissions conservées sans exposer de dossier, incertaines=%i", async (uncertain, color) => {
  const fixture = { ...row, ordinaryCleanupRunning: 1, ordinaryCleanupUncertain: uncertain, oldestOrdinaryCleanupAt: observedAt,
    id: "private-admission", resources: ["private-path"] };
  const observation = await observeDeletionRegister(fixture, observedAt,
    () => ({ read: async (_epoch, rank) => rank === 5 ? "fixture" : null }), epoch);
  const status = maintenanceStatus({ observedAt, recovery: "open", counts: fixture, ...observation });
  expect(status.registerQueue).toMatchObject({ status: color, value: {
    ordinaryCleanupRunning: 1, ordinaryCleanupUncertain: uncertain, oldestOrdinaryCleanupAt: observedAt,
  } });
  expect(JSON.stringify(status)).not.toMatch(/private-admission|private-path/);
  expect(status.deletions.status).toBe("green");
});

it("affiche la borne signée et la restauration historique sans créditer l’état courant", () => {
  const proof = { rank: 2, verifiedAt: "2025-12-01T18:00:00Z" };
  const status = maintenanceStatus({ observedAt, recovery: "open", release: proof });
  expect(status.recoveryCut).toEqual({ status: "green", verifiedAt: proof.verifiedAt, value: { attestedRank: 2 } });
  expect(status.restoration).toEqual({ status: "green", verifiedAt: proof.verifiedAt, value: "verified" });
  expect(status.register.status).toBe("grey");
});

it("vérifie la tête courante et différencie indisponibilité, anomalie du registre et purge", async () => {
  const read = vi.fn(async (_epoch: string, rank: number) => rank === 5 ? "fixture" : null);
  expect((await observeDeletionRegister(row, observedAt, () => ({ read }), epoch)).register.value?.state).toBe("head-read-verified");
  expect(read.mock.calls).toEqual([[epoch, 5], [epoch, 6]]);
  read.mockRejectedValueOnce(new Error("provider unavailable"));
  const outage = await observeDeletionRegister(row, observedAt, () => ({ read }), epoch);
  expect(outage.register).toMatchObject({ status: "red", value: { state: "unavailable" } });
  const queue = { ...row, pending: 1, registerFailures: 1, registerConflicts: 1, lastFailureAt: observedAt };
  const conflict = await observeDeletionRegister(queue, observedAt, () => ({ read }), epoch);
  const status = maintenanceStatus({ observedAt, recovery: "open", counts: queue, ...conflict });
  expect(status.register).toMatchObject({ status: "red", value: { state: "divergent" } });
  expect(status.registerQueue).toMatchObject({ status: "red", value: { failures: 1, conflicts: 1, lastFailureAt: observedAt } });
  expect(status.deletions.value?.anomalies).toBe(0);
});
