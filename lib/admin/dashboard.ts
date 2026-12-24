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

/**
 * The reference rule. The database applies its mirror, `memorialCondition`
 * (lib/adapters/supabase/memorial-filters.ts), to count and to filter.
 */
export function bucketsOf(memorial: DashboardMemorial, now: Date): MemorialBuckets {
  return {
    level: memorial.accessLevel === "avis" ? "free" : memorial.accessLevel === "complet" ? "premium" : "unknown",
    publication: publicationBucket(memorial, now),
    collection: isCollectionId(memorial.skin) ? memorial.skin : "other",
  };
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

/** The latest events of several sources, each already limited to `limit`. */
export function recentActivity(
  sources: readonly (readonly DashboardEvent[])[],
  limit = RECENT_ACTIVITY_LIMIT,
): DashboardEvent[] {
  return sources
    .flat()
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, limit);
}
