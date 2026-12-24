import type { AccessLevel } from "@/config/access-levels";
import { isCollectionId, type CollectionId } from "@/config/skins";
import type { SupportPublicationState } from "./support-publication";

/**
 * Mission 12-C.1 — the founder's dashboard, as pure functions over
 * administrative facts. No content, no name, no address: a memorial is an
 * id, a level, a collection, a state and dates.
 *
 * ## No double counting
 *
 * The unit is the memorial, never the right or the purchase. Each of the
 * three breakdowns is a partition: every active memorial falls in exactly
 * one bucket of each, so each breakdown adds up to `total`. What a
 * breakdown cannot name is counted apart, never folded into a neighbour.
 */
export interface DashboardMemorial {
  id: string;
  entitlementId: string;
  accessLevel: AccessLevel | null;
  skin: string;
  publicationState: SupportPublicationState;
  /** End of the recovery period of a free draft; `null` when none is stored. */
  freeDraftRecoveryUntil: string | null;
  createdAt: string;
  firstPublishedAt: string | null;
  /** End of public visibility for the current level, when one is stored. */
  visibleUntil: string | null;
}

export interface DashboardActivation {
  entitlementId: string;
  activatedAt: string;
}

export interface DashboardCounters {
  /** Every memorial except the permanently deleted ones. */
  total: number;
  level: Record<"free" | "premium" | "unknown", number>;
  publication: Record<"online" | "inPreparation" | "offline" | "unknown", number>;
  collection: Record<CollectionId | "other", number>;
}

type PublicationBucket = keyof DashboardCounters["publication"];

/** The one bucket a memorial falls in, for each breakdown. */
export interface MemorialBuckets {
  level: keyof DashboardCounters["level"];
  publication: PublicationBucket;
  collection: keyof DashboardCounters["collection"];
}

function publicationBucket(memorial: DashboardMemorial, now: Date): PublicationBucket {
  switch (memorial.publicationState) {
    case "online":
      return "online";
    case "draft":
    case "ready": {
      // State E8 of the free contract: its recovery period is over, nobody
      // is preparing it any more.
      const until = memorial.freeDraftRecoveryUntil;
      const over = memorial.accessLevel === "avis" && until !== null && Date.parse(until) <= now.getTime();
      return over ? "offline" : "inPreparation";
    }
    case "unknown":
      return "unknown";
    default:
      return "offline";
  }
}

export function isActiveMemorial(memorial: DashboardMemorial): boolean {
  return memorial.publicationState !== "deleted";
}

/** Shared by the counters and the memorial list, so that both always agree. */
export function bucketsOf(memorial: DashboardMemorial, now: Date): MemorialBuckets {
  return {
    level: memorial.accessLevel === "avis" ? "free" : memorial.accessLevel === "complet" ? "premium" : "unknown",
    publication: publicationBucket(memorial, now),
    collection: isCollectionId(memorial.skin) ? memorial.skin : "other",
  };
}

export function countMemorials(memorials: readonly DashboardMemorial[], now: Date): DashboardCounters {
  const counters: DashboardCounters = {
    total: 0,
    level: { free: 0, premium: 0, unknown: 0 },
    publication: { online: 0, inPreparation: 0, offline: 0, unknown: 0 },
    collection: { intemporel: 0, epure: 0, other: 0 },
  };
  for (const memorial of memorials.filter(isActiveMemorial)) {
    counters.total += 1;
    const buckets = bucketsOf(memorial, now);
    counters.level[buckets.level] += 1;
    counters.publication[buckets.publication] += 1;
    counters.collection[buckets.collection] += 1;
  }
  return counters;
}

/**
 * - `created`: `memorials.created_at`;
 * - `published`: `memorials.first_published_at`, the FIRST publication only;
 * - `activated`: `entitlements.redeemed_at` of a Premium right.
 *
 * Activating a right is never a publication. A free tribute also redeems a
 * technical right when it is created: that is a creation, not an activation.
 */
export type DashboardEvent = {
  type: "created" | "published" | "activated";
  at: string;
  /** What Support can be opened on. */
  reference: { kind: "memorialId" | "entitlementId"; id: string };
};

export const RECENT_ACTIVITY_LIMIT = 10;

export function recentActivity(
  memorials: readonly DashboardMemorial[],
  activations: readonly DashboardActivation[],
  limit = RECENT_ACTIVITY_LIMIT,
): DashboardEvent[] {
  const deletedRights = new Set(
    memorials.filter((memorial) => !isActiveMemorial(memorial)).map((memorial) => memorial.entitlementId),
  );
  const events: DashboardEvent[] = memorials.filter(isActiveMemorial).flatMap((memorial) => {
    const reference = { kind: "memorialId", id: memorial.id } as const;
    return [
      ...(memorial.firstPublishedAt
        ? [{ type: "published", at: memorial.firstPublishedAt, reference } as const]
        : []),
      { type: "created", at: memorial.createdAt, reference } as const,
    ];
  });
  for (const { entitlementId, activatedAt } of activations) {
    if (deletedRights.has(entitlementId)) continue;
    events.push({ type: "activated", at: activatedAt, reference: { kind: "entitlementId", id: entitlementId } });
  }
  return events.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, limit);
}
