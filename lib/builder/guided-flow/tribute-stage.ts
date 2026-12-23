import type { MemorialStatus } from "@/types/memorial";
import type { JourneyScreenId } from "./journey";

/**
 * UX-B — where the tribute itself stands, for the family:
 *
 * - `preparing`: never published, something left on the path;
 * - `finished`: never published, the whole path treated;
 * - `published`;
 * - `publishedWithChanges`: published, and the private draft would publish
 *   something different (the server's own republication reading).
 *
 * A word, never a right: what may be published stays the server's decision.
 * `null` for a status that has no such word here (`editing`, `archived`).
 */
export type TributeStage = "preparing" | "finished" | "published" | "publishedWithChanges";

export function resolveTributeStage(
  status: MemorialStatus,
  current: JourneyScreenId | null,
  unpublishedChanges: boolean,
): TributeStage | null {
  if (status === "draft" || status === "ready") return current === null ? "finished" : "preparing";
  if (status !== "published") return null;
  return unpublishedChanges ? "publishedWithChanges" : "published";
}
