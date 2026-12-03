import { requireAdminForRequest } from "./admin-session";
import { createServiceRoleSupabaseClient } from "../supabase/service-role-client";
import { heritageRecoveryRelease, heritageTrafficAllowed } from "../owner/deletion-recovery-gate";

export type MaintenanceColor = "green" | "orange" | "red" | "grey";
export type MaintenanceObservation<T> = { status: MaintenanceColor; verifiedAt: string | null; value: T | null };

type Counts = { pending: number; purging: number; purged: number; anomalies: number };
export interface MaintenanceStatus {
  observedAt: string;
  backups: MaintenanceObservation<{ lastSuccessfulAt: string; availablePoints: number }>;
  register: MaintenanceObservation<{ lastVerifiedRank: number }>;
  deletions: MaintenanceObservation<Counts>;
  restoration: MaintenanceObservation<"blocked" | "verified">;
  reopening: MaintenanceObservation<"locked" | "open">;
}

function unverified<T>(): MaintenanceObservation<T> {
  return { status: "grey", verifiedAt: null, value: null };
}

export function maintenanceStatus(input: {
  observedAt: string;
  counts?: Counts;
  recovery: "unverified" | "locked" | "open";
  release?: { rank: number; verifiedAt: string };
  backups?: MaintenanceStatus["backups"];
}): MaintenanceStatus {
  const { observedAt, counts, recovery } = input;
  return {
    observedAt,
    backups: input.backups ?? unverified(),
    register: input.release ? { status: "green", verifiedAt: input.release.verifiedAt,
      value: { lastVerifiedRank: input.release.rank } } : unverified(),
    deletions: counts ? { status: counts.anomalies > 0 ? "red" : counts.pending > 0 ? "orange" : "green",
      verifiedAt: observedAt, value: counts } : unverified(),
    restoration: recovery === "locked" ? { status: "red", verifiedAt: observedAt, value: "blocked" }
      : input.release ? { status: "green", verifiedAt: input.release.verifiedAt, value: "verified" } : unverified(),
    reopening: recovery === "unverified" ? unverified()
      : { status: recovery === "locked" ? "red" : "green", verifiedAt: observedAt, value: recovery },
  };
}

function readCounts(value: unknown): Counts | undefined {
  const c = value as Partial<Counts> | null;
  if (!c) return undefined;
  const { pending, purging, purged, anomalies } = c;
  const count = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  if (!count(pending) || !count(purging) || !count(purged) || !count(anomalies)) return undefined;
  return { pending, purging, purged, anomalies };
}

export async function readAdminMaintenanceStatus(): Promise<MaintenanceStatus | null> {
  if ((await requireAdminForRequest()).status !== "granted") return null;
  const release = heritageRecoveryRelease() ?? undefined;
  const recovery = release ? "open" : heritageTrafficAllowed() ? "unverified" : "locked";
  let counts: Counts | undefined;
  if (recovery !== "locked") {
    try {
      const { data, error } = await createServiceRoleSupabaseClient().rpc("memorial_deletion_operational_counts_v1");
      if (!error) counts = readCounts(data);
    } catch {
      // A lookup failure has no numerical value.
    }
  }
  return maintenanceStatus({ observedAt: new Date().toISOString(), counts, recovery, release });
}
