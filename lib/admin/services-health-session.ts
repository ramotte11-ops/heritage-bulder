import { unstable_rethrow } from "next/navigation";
import { requireAdminForRequest } from "./admin-session";
import { readAdminMaintenanceStatus } from "./maintenance-status";
import { backupsFinding, registerFinding, snapshotOf, type Finding, type HealthSnapshot } from "./services-health";
import { isOfficialSupabase, probeDatabase, probeMedia, probePayment, probeSite, probeVideo } from "./services-probes";

/**
 * SERVER ONLY. Mission 12-C.3 — the only way into the probes. The gate is
 * resolved here on every call, before any probe and before the kept result
 * is handed out.
 *
 * The last result is kept in this server instance's memory only: nothing is
 * written anywhere. Another instance, or a restart, checks again — which is
 * bounded, and never shows an old result as a new one.
 */
const REUSED_FOR_MS = 10 * 60_000;
/** Even on request, never more often than this. */
export const MINIMUM_INTERVAL_MS = 30_000;

let last: HealthSnapshot | null = null;
let running: Promise<HealthSnapshot> | null = null;

export type HealthOutcome = { status: "denied" } | { status: "completed"; snapshot: HealthSnapshot };

const UNDETERMINED: Finding = { status: "grey", explanation: "Ce contrôle n’a pas pu être effectué." };
const OTHER_DATABASE: Finding = {
  status: "grey",
  explanation: "Cette version n’est pas reliée à la base officielle de HERITAGE : aucun contrôle n’a été effectué.",
};

async function finding(name: string, probe: () => Promise<Finding>): Promise<Finding> {
  try {
    return await probe();
  } catch (error) {
    unstable_rethrow(error);
    console.error("Health check failed:", name);
    return UNDETERMINED;
  }
}

async function check(): Promise<HealthSnapshot> {
  const official = isOfficialSupabase();
  const onOfficial = (name: string, probe: () => Promise<Finding>) => (official ? finding(name, probe) : OTHER_DATABASE);
  const maintenance = official ? readAdminMaintenanceStatus() : null;
  const fromMaintenance = (read: (status: NonNullable<Awaited<typeof maintenance>>) => Finding) => async () => {
    const status = await maintenance;
    return status ? read(status) : UNDETERMINED;
  };
  const [site, database, media, video, payment, backups, register] = await Promise.all([
    finding("site", () => probeSite()),
    onOfficial("database", probeDatabase),
    onOfficial("media", probeMedia),
    finding("video", () => probeVideo()),
    finding("payment", () => probePayment()),
    onOfficial("backups", fromMaintenance((status) => backupsFinding(status.backups))),
    onOfficial("register", fromMaintenance(registerFinding)),
  ]);
  last = snapshotOf({ site, database, media, video, payment, backups, register }, new Date().toISOString(), last);
  return last;
}

export async function loadServicesHealth({ refresh = false } = {}): Promise<HealthOutcome> {
  if ((await requireAdminForRequest()).status !== "granted") return { status: "denied" };
  const age = last ? Date.now() - Date.parse(last.checkedAt) : Infinity;
  if (last && age < (refresh ? MINIMUM_INTERVAL_MS : REUSED_FOR_MS)) return { status: "completed", snapshot: last };
  // Two administrators at once share one series of checks.
  running ??= check().finally(() => { running = null; });
  return { status: "completed", snapshot: await running };
}
