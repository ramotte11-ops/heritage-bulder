import { requireAdminForRequest } from "./admin-session";
import { observeMaintenanceStatus, type MaintenanceStatus } from "./maintenance-status";

/** SERVER ONLY. The administrators' way into the maintenance observation. `null`: refused. */
export async function readAdminMaintenanceStatus(): Promise<MaintenanceStatus | null> {
  if ((await requireAdminForRequest()).status !== "granted") return null;
  return observeMaintenanceStatus();
}
