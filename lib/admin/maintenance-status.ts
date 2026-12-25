import { requireAdminForRequest } from "./admin-session";
import { createServiceRoleSupabaseClient } from "../supabase/service-role-client";
import { heritageRecoveryRelease, heritageTrafficAllowed } from "../owner/deletion-recovery-gate";
import { deletionDigest, emptyDeletionDigest, type DeletionRegister } from "../owner/deletion-ledger";
import { deletionRegisterConfiguration } from "../owner/deletion-register-configuration";
import { netlifyDeletionRegister } from "../owner/netlify-deletion-register";

export type MaintenanceColor = "green" | "orange" | "red" | "grey";
export type MaintenanceObservation<T> = { status: MaintenanceColor; verifiedAt: string | null; value: T | null };

type Counts = { pending: number; purging: number; purged: number; anomalies: number };
type RegisterState = "unqualified" | "frozen" | "head-read-verified" | "unavailable" | "divergent" | "pending";
type RegisterQueue = {
  pending: number;
  failures: number;
  conflicts: number;
  oldestPendingAt: string | null;
  lastAttemptAt: string | null;
  lastFailureAt: string | null;
  ordinaryCleanupRunning: number;
  ordinaryCleanupUncertain: number;
  oldestOrdinaryCleanupAt: string | null;
};
export interface MaintenanceStatus {
  observedAt: string;
  backups: MaintenanceObservation<{ lastSuccessfulAt: string; availablePoints: number }>;
  register: MaintenanceObservation<{ state: RegisterState; confirmedRank: number | null }>;
  registerQueue: MaintenanceObservation<RegisterQueue>;
  recoveryCut: MaintenanceObservation<{ attestedRank: number }>;
  deletions: MaintenanceObservation<Counts>;
  restoration: MaintenanceObservation<"verified">;
  reopening: MaintenanceObservation<"locked" | "open">;
}

function unverified<T>(): MaintenanceObservation<T> {
  return { status: "grey", verifiedAt: null, value: null };
}

export function maintenanceStatus(input: {
  observedAt: string;
  counts?: unknown;
  recovery: "unverified" | "locked" | "open";
  release?: { rank: number; verifiedAt: string };
  register?: MaintenanceStatus["register"];
  registerQueue?: RegisterQueue;
  backups?: MaintenanceStatus["backups"];
}): MaintenanceStatus {
  const { observedAt, recovery } = input;
  const counts = readCounts(input.counts);
  return {
    observedAt,
    backups: input.backups ?? unverified(),
    register: input.register ?? unverified(),
    registerQueue: input.registerQueue ? {
      status: input.registerQueue.conflicts > 0 || input.registerQueue.ordinaryCleanupUncertain > 0 ? "red"
        : input.registerQueue.pending > 0 || input.registerQueue.ordinaryCleanupRunning > 0 ? "orange" : "green",
      verifiedAt: observedAt, value: input.registerQueue,
    } : unverified(),
    recoveryCut: input.release ? { status: "green", verifiedAt: input.release.verifiedAt,
      value: { attestedRank: input.release.rank } } : unverified(),
    deletions: counts ? { status: counts.anomalies > 0 ? "red" : counts.pending > 0 ? "orange" : "green",
      verifiedAt: observedAt, value: counts } : unverified(),
    restoration: input.release ? { status: "green", verifiedAt: input.release.verifiedAt, value: "verified" } : unverified(),
    reopening: recovery === "unverified" ? unverified()
      : { status: recovery === "locked" ? "red" : "green", verifiedAt: observedAt, value: recovery },
  };
}

const count = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const date = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;

function readCounts(value: unknown): Counts | undefined {
  const c = value as Partial<Counts> | null;
  if (!c) return undefined;
  const { pending, purging, purged, anomalies } = c;
  if (!count(pending) || !count(purging) || !count(purged) || !count(anomalies)) return undefined;
  return { pending, purging, purged, anomalies };
}

export async function observeDeletionRegister(
  value: unknown, observedAt: string, register: (() => Pick<DeletionRegister, "read">) | null, epoch?: string,
): Promise<{ register: MaintenanceStatus["register"]; registerQueue?: RegisterQueue }> {
  const row = value as Record<string, unknown> | null;
  const counts = readCounts(value);
  const rank = count(row?.rank) && row.rank < Number.MAX_SAFE_INTEGER ? row.rank : null;
  const anomalies = row && counts && count(row.registerFailures) && count(row.registerConflicts)
      && count(row.ordinaryCleanupRunning) && count(row.ordinaryCleanupUncertain) ? {
    pending: counts.pending, failures: row.registerFailures, conflicts: row.registerConflicts,
    oldestPendingAt: date(row.oldestPendingAt), lastAttemptAt: date(row.lastAttemptAt), lastFailureAt: date(row.lastFailureAt),
    ordinaryCleanupRunning: row.ordinaryCleanupRunning, ordinaryCleanupUncertain: row.ordinaryCleanupUncertain,
    oldestOrdinaryCleanupAt: date(row.oldestOrdinaryCleanupAt),
  } : undefined;
  function observation(state: RegisterState, status: MaintenanceColor) {
    return { register: { status, verifiedAt: observedAt, value: { state, confirmedRank: rank } }, registerQueue: anomalies };
  }
  if (!register || !epoch || row?.qualified === false) return observation("unqualified", "red");
  if (!row || row.qualified !== true || rank === null || typeof row.digest !== "string"
      || !/^[0-9a-f]{64}$/.test(row.digest) || typeof row.headSealed !== "boolean" || !anomalies || !counts) {
    return observation("unavailable", "red");
  }
  if (row.frozen === true) return observation("frozen", "orange");
  if (row.frozen !== false) return observation("unavailable", "red");
  try {
    const source = register();
    const current = rank === 0 ? emptyDeletionDigest : await source.read(epoch, rank);
    if (current === null) return observation("divergent", "red");
    if ((rank === 0 ? current : deletionDigest(current)) !== row.digest) return observation("divergent", "red");
    const next = await source.read(epoch, rank + 1);
    if (anomalies?.conflicts || (!row.headSealed && next !== null)) return observation("divergent", "red");
    if (counts.pending > 0) return observation("pending", "orange");
    if (next !== null) return observation("divergent", "red");
    return observation("head-read-verified", "green");
  } catch {
    return observation("unavailable", "red");
  }
}

export async function readAdminMaintenanceStatus(): Promise<MaintenanceStatus | null> {
  if ((await requireAdminForRequest()).status !== "granted") return null;
  return observeMaintenanceStatus();
}

/** SERVER ONLY, no session: for the scheduled watch (12-C.4-B). A request goes through the gate above. */
export async function observeMaintenanceStatus(): Promise<MaintenanceStatus> {
  const release = heritageRecoveryRelease() ?? undefined;
  const recovery = release ? "open" : heritageTrafficAllowed() ? "unverified" : "locked";
  const observedAt = new Date().toISOString();
  let registerStatus: unknown = null;
  let live: Awaited<ReturnType<typeof observeDeletionRegister>> | undefined;
  if (recovery !== "locked") {
    const config = deletionRegisterConfiguration();
    try {
      const { data, error } = await createServiceRoleSupabaseClient().rpc("read_memorial_deletion_register_status_v1",
        { p_epoch: config?.epoch ?? null, p_configuration: config?.digest ?? null }).abortSignal(AbortSignal.timeout(3000));
      if (!error) registerStatus = data;
    } catch {
      // The registry observation reports an unavailable lookup.
    }
    live = await observeDeletionRegister(registerStatus, observedAt,
      config ? () => netlifyDeletionRegister(process.env, AbortSignal.timeout(3500)) : null, config?.epoch);
  }
  return maintenanceStatus({ observedAt, counts: registerStatus, recovery, release, ...live });
}
