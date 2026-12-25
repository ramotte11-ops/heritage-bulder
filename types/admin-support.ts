import type { AccessLevel } from "@/config/access-levels";
import type { EditorialContext, MemorialType } from "@/config/memorial";
import type { Language } from "@/config/languages";
import type { Skin, SkinVariant } from "@/config/skins";
import type { SupportPublicationState } from "@/lib/admin/support-publication";
import type { Entitlement } from "@/types/entitlement";
import type { MemorialStatus } from "@/types/memorial";

/**
 * Mission 015A — what HERITAGE staff are shown about a memorial while
 * doing support, and nothing more.
 *
 * Deliberately NOT `StoredMemorial`. That type carries `draft` and
 * `published` content, composed across three tables. Support needs to
 * know that a memorial EXISTS, which right it came from, and what state
 * it is in — never what a family wrote in it. A support tool that can
 * read grief text is a support tool that will, eventually, read grief
 * text.
 *
 * So this is a summary type in its own right rather than a `Pick` of the
 * bigger one: the columns it lists are the columns the query selects,
 * and content is not merely omitted from the view — it is never read.
 */
export interface OwnerSupportSummary {
  id: string;
  email: string;
  /**
   * Whether this owner has ever completed the (not yet built) magic-link
   * flow and linked a Supabase Auth account — Mission 011B's "unlinked
   * owner" case. Support needs exactly this yes/no fact, never the
   * identifier it is derived from: `Owner.authUserId` itself is never
   * read past the adapter that computes this field. See
   * `lib/adapters/supabase/admin-support-repository.ts`.
   */
  hasAuthAccount: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MemorialSupportSummary {
  id: string;
  ownerId: string;
  entitlementId: string;
  memorialType: MemorialType;
  /** NULL between redemption and the family's own choices (Mission 011A). */
  editorialContext: EditorialContext | null;
  skin: Skin;
  /** Mission 029B — never nullable, decided at redemption like `skin`. */
  skinVariant: SkinVariant;
  language: Language | null;
  status: MemorialStatus;
  /** 12-REC-02-B — the tribute's effective level: `avis` (Gratuit) or `complet` (Premium). */
  accessLevel: AccessLevel;
  /** 12-REC-02-B — already decided by the adapter; see `supportPublicationState`. */
  publicationState: SupportPublicationState;
  firstPublishedAt: string | null;
  /** End of public visibility for the current level, when one is stored. */
  visibleUntil: string | null;
  slug: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * 12-REC-02-B — a right as support sees it. Its own type rather than a
 * new field on `Entitlement`, which activation and commerce share.
 * `accessLevel` is nullable because the column still is.
 */
export interface EntitlementSupportSummary extends Entitlement {
  accessLevel: AccessLevel | null;
}
