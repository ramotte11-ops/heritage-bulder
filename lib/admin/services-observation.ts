import type { MaintenanceStatus } from "./maintenance-status";
import { backupsFinding, registerFinding, type Finding, type ServiceId } from "./services-health";
import { isOfficialSupabase, probeDatabase, probeMedia, probePayment, probeSite, probeVideo } from "./services-probes";

/**
 * SERVER ONLY. Mission 12-C.3 — one series of checks, shared by the page
 * (services-health-session.ts, behind the administrators' gate) and by the
 * scheduled watch of 12-C.4-B. It has no gate of its own, and never imports
 * Next.js: Netlify publishes the watch without it, and it would not load.
 */
const UNDETERMINED: Finding = { status: "grey", explanation: "Ce contrôle n’a pas pu être effectué." };
const OTHER_DATABASE: Finding = {
  status: "grey",
  explanation: "Cette version n’est pas reliée à la base officielle de HERITAGE : aucun contrôle n’a été effectué.",
};

const REGISTER_SILENT: Finding = { status: "red", explanation: "Le registre indépendant n’a pas répondu dans le délai prévu." };

/** Above the maintenance reads' own limits, which do not count the Blobs client's retries. */
const MAINTENANCE_TIMEOUT_MS = 7_000;

/** Lets a framework's own signal through instead of taking it for a failed check. */
type Rethrow = (error: unknown) => void;

async function finding(name: string, probe: () => Promise<Finding>, rethrow: Rethrow): Promise<Finding> {
  try {
    return await probe();
  } catch (error) {
    rethrow(error);
    console.error("Health check failed:", name);
    return UNDETERMINED;
  }
}

export async function observeServices(
  readMaintenance: () => Promise<MaintenanceStatus | null>, rethrow: Rethrow = () => {},
): Promise<Record<ServiceId, Finding>> {
  const official = isOfficialSupabase();
  const onOfficial = (name: string, probe: () => Promise<Finding>) => (official ? finding(name, probe, rethrow) : OTHER_DATABASE);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const maintenance = official ? Promise.race([
    readMaintenance(),
    new Promise<"silent">((resolve) => { timer = setTimeout(resolve, MAINTENANCE_TIMEOUT_MS, "silent"); }),
  ]).finally(() => clearTimeout(timer)) : null;
  const fromMaintenance = (read: (status: MaintenanceStatus) => Finding, silent: Finding) => async () => {
    const status = await maintenance;
    return status === "silent" ? silent : status ? read(status) : UNDETERMINED;
  };
  const [site, database, media, video, payment, backups, register] = await Promise.all([
    finding("site", () => probeSite(), rethrow),
    onOfficial("database", probeDatabase),
    onOfficial("media", probeMedia),
    finding("video", () => probeVideo(), rethrow),
    finding("payment", () => probePayment(), rethrow),
    onOfficial("backups", fromMaintenance((status) => backupsFinding(status.backups), UNDETERMINED)),
    onOfficial("register", fromMaintenance((status) => registerFinding(status, process.env.HERITAGE_MEMORIAL_DELETION === "enabled"), REGISTER_SILENT)),
  ]);
  return { site, database, media, video, payment, backups, register };
}
