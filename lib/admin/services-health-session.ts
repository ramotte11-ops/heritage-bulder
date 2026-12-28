import { unstable_rethrow } from "next/navigation";
import { requireAdminForRequest } from "./admin-session";
import { readAdminMaintenanceStatus } from "./maintenance-session";
import { snapshotOf, type HealthSnapshot } from "./services-health";
import { observeServices } from "./services-observation";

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

async function check(): Promise<HealthSnapshot> {
  last = snapshotOf(await observeServices(readAdminMaintenanceStatus, unstable_rethrow), new Date().toISOString(), last);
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
