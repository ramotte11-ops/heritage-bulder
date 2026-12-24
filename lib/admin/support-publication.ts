import {
  isMemorialPubliclyVisible,
  type PublicVisibilityColumns,
} from "@/lib/memorial/public/public-visibility";

/**
 * Mission 12-REC-02-B — the one publication fact support is shown.
 *
 * `memorials.status` alone is misleading: a tribute the family withdrew,
 * or whose public period ended, is still `published`. The visibility
 * decision itself is not re-implemented: it is the rule the owner space
 * already uses. The raw columns stop at the adapter that reads them.
 */
export type SupportPublicationState =
  | "draft"
  | "ready"
  | "online"
  | "withdrawn"
  | "keptPrivate"
  | "expired"
  | "editing"
  | "archived"
  | "deleted"
  /** A stored status this code does not know. Never read as a draft. */
  | "unknown";

export function supportPublicationState(
  columns: PublicVisibilityColumns & { permanentlyDeletedAt?: unknown },
  now: Date,
): SupportPublicationState {
  if (columns.permanentlyDeletedAt != null) return "deleted";
  switch (columns.status) {
    case "draft":
    case "ready":
    case "editing":
    case "archived":
      return columns.status;
    case "published":
      if (columns.voluntarilyWithdrawnAt != null) return "withdrawn";
      if (columns.conversionKeptPrivateAt != null) return "keptPrivate";
      return isMemorialPubliclyVisible(columns, now) ? "online" : "expired";
    default:
      return "unknown";
  }
}
