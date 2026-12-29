import type { Language } from "@/config/languages";
import type { DeletionKind } from "@/lib/owner/memorial-deletion";

/**
 * Builder continuity mission — the narrowest contract for the one
 * question the owner space (/owner) asks: "which memorials does this
 * Owner have, so they can reopen their Builder without knowing a UUID?"
 *
 * A separate port on purpose. `MemorialConfigRepository` deliberately
 * has no listing method (see its own docstring): which memorial is
 * opened is decided upstream, and whether it may be opened is decided by
 * `authorizeMemorialAccess`. This port is that "upstream" — it only
 * offers links; every link still goes through the Builder route's own
 * per-request authorization, unchanged.
 *
 * Returns a list, never "the" memorial: V1 sells 1 purchase = 1
 * memorial, but an Owner may hold several over time, and nothing here
 * assumes otherwise.
 */
export interface OwnedMemorialSummary {
  id: string;
  deletion?: DeletionKind;
  /** The Hero's display name (T03) when one has been entered — a label
   * only, `null` until then. Never used for any decision. */
  displayName: string | null;
  createdAt: string; // ISO 8601
  /** The Builder language, for the family-space copy. */
  language: Language | null;
  /** QG 016 / M4 — the public slug, ONLY while the memorial is publicly
   * consultable (`isMemorialPubliclyVisible`, the mirror of
   * `memorial_publicly_visible_v1`) and the slug has the only shape
   * publication produces (`isPublicSlugShape`). `null` otherwise: a draft,
   * an expired free notice, an `editing` or `archived` memorial, any
   * unreadable column. Drives the « Voir mon hommage » link only. */
  publicSlug: string | null;
  /** Present only when the owner-facing schema supports voluntary withdrawal.
   * `keptPrivate` (14-T2, F1): private since a Premium conversion found the
   * free public period over — distinct from the family's own withdrawal. */
  visibility?: { withdrawn: boolean; keptPrivate: boolean; revision: number; entitled: boolean };
  /** The real stored deadlines of an unpublished free tribute. Past dates
   * are preserved for the account-authorized per-tribute reminder.
   * `null` otherwise. They never decide the account's free right. */
  freeDeadlines?: { publishUntil: string | null; draftUntil: string | null } | null;
  /** T2-UX (UX-05) — the access level, for display only: `null` for a free
   * tribute. `startsAtPublication` for a Premium tribute never published
   * (the ten years begin at its first publication); otherwise `until` is the
   * real stored end (`complete_until`), `null` if unreadable. Never used for
   * any decision: every server-side right check stays where it is. */
  premium?: { startsAtPublication: boolean; until: string | null } | null;
  /** 09-Q — once published: the permanent address, kept while the tribute is
   * private or its period over. Shown to its own family only; `publicSlug`
   * above remains the only sign that the public page answers. */
  sharing?: TributeSharing;
}

export interface TributeSharing {
  publicSlug: string;
  state: "online" | "private" | "ended";
  /** The stored end of the publication period; `null` when there is none. */
  until: string | null;
  /** Read from `access_level`: also decides, server-side, who receives the SVG. */
  premium: boolean;
}

export interface OwnedMemorialListRepository {
  /**
   * The memorials owned by `ownerId`, oldest first.
   *
   * `ownerId` must be the Owner the SERVER resolved from the validated
   * session (`getHeritageActor` → `requireOwner`), never a value from
   * the request. Implementations must additionally run under that same
   * session's row-level security, so a wrong `ownerId` can only ever
   * narrow the result, never widen it.
   *
   * A genuine repository failure rejects — an empty list means "no
   * memorial", never "the read failed".
   */
  listOwnedMemorials(ownerId: string): Promise<OwnedMemorialSummary[]>;
}
