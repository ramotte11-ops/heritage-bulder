/**
 * A skin determines a memorial's visual identity (colors, typography,
 * layout). The client picks an offer, not a skin directly — an offer
 * determines the *set* of skins it grants access to
 * (`config/offers.ts`'s `allowedSkins`), never a single skin value
 * baked in here (Mission 006). No visual definition of any skin exists
 * yet; this only reserves each one's place as a configuration value.
 *
 * V1 ships one skin per cultural offer, but nothing in this file (or in
 * `config/offers.ts`) limits an offer to exactly one — adding a second
 * or third skin to an existing culture is only ever a config change
 * (plus, the first time a literally new skin id is introduced, an
 * additive migration widening the `memorials.skin_id` CHECK — see
 * supabase/README.md).
 */

// V1 segmentation (QG/PO doctrine) — see config/offers.ts's OFFER_IDS
// comment for the full correspondence and why `africain` is retired.
//
// 13-L1 — `epure` joins as the second ARTISTIC COLLECTION of the Intemporel
// offer (contrat multicollection V1.1 § 3.1, avenant V1.2). It is a visual
// identity, never a product: the offer, rights, prices, deadlines and HH1 keys
// stay those of Intemporel (`config/offers.ts`). Whether a family may pick it
// for a NEW choice is decided server-side by
// `lib/memorial/collection-access.ts`; it is closed by default.
export const SKINS = ["intemporel", "musulman", "juif", "hindou", "epure"] as const;

export type Skin = (typeof SKINS)[number];

/**
 * Mission 029B — a skin's light/dark declination.
 *
 * `SkinVariant` is an INDEPENDENT dimension from `Skin`, never a second
 * skin identity. HERITAGE V1 keeps exactly the four `SKINS` above; each
 * one now has two visual siblings (`4 skins × 2 variants = 8 renders`),
 * never `musulman-light` / `musulman-dark` as distinct skin ids. See
 * AGENTS.md Mission 029B sections 2-4 for the full doctrine this
 * encodes.
 *
 * This is NOT `prefers-color-scheme`, the OS/browser dark mode, or any
 * other system/device setting — see Mission 029B section 3. It is a
 * HERITAGE artistic ambiance persisted on the Memorial itself (section
 * 5): a dark memorial stays dark regardless of the visitor's device.
 * Nothing in this codebase may resolve a `SkinVariant` from
 * `window.matchMedia` or a `@media (prefers-color-scheme: …)` rule for
 * this purpose — `lib/memorial/skin-runtime.ts` is the one place a raw
 * value becomes a validated `SkinVariant`, and it never falls back to
 * either member of this list (section 10).
 */
export const SKIN_VARIANTS = ["light", "dark"] as const;

export type SkinVariant = (typeof SKIN_VARIANTS)[number];

/**
 * 13-L1 — the artistic collections a family may move between inside one
 * offer (contrat V1.1 § 3.1). Cultural skins (`musulman`, `juif`, `hindou`)
 * are not collections of this registry and never change once created.
 *
 * - `variants`: the ambiances the collection actually ships. Épure is Light
 *   only in V1; a stored `dark` on an Épure memorial is kept untouched (it is
 *   the family's Intemporel choice, found again on a return) and simply
 *   renders as Épure Light through `effectiveLook`.
 * - `openToFamilies`: availability to NEW choices only. Never read at render
 *   time: a published Épure memorial keeps rendering when Épure is closed.
 *   Opening Épure is a reviewed code change (contrat V1.1 § 3.9), never a
 *   runtime switch. Épure is open to every family since the PO decision of
 *   2026-12-15 (no lock anywhere on the Builder path).
 */
export const COLLECTION_IDS = ["intemporel", "epure"] as const;

export type CollectionId = (typeof COLLECTION_IDS)[number];

/** The collection a new tribute starts from when none is stored. */
export const DEFAULT_COLLECTION: CollectionId = "intemporel";

/**
 * The artistic family a collection belongs to; every future cultural
 * declination inherits one of these two. The family alone decides the photo
 * framing: two crops at most, whatever the number of collections, stored
 * where they already are (`hero.photo.crop` / `cropsBySkin.epure`).
 */
export type ArtisticFamily = "intemporel" | "epure";

export interface CollectionDefinition {
  variants: readonly SkinVariant[];
  family: ArtisticFamily;
  openToFamilies: boolean;
}

export const COLLECTIONS: Readonly<Record<CollectionId, CollectionDefinition>> = {
  intemporel: { variants: ["light", "dark"], family: "intemporel", openToFamilies: true },
  epure: { variants: ["light"], family: "epure", openToFamilies: true },
};

export function isCollectionId(value: unknown): value is CollectionId {
  return typeof value === "string" && (COLLECTION_IDS as readonly string[]).includes(value);
}

/**
 * UX-B (PO) — is there an ambiance to choose? Only when the selected
 * collection really ships several (`variants`): Intemporel today, never
 * Épure. A skin outside this registry offers none here.
 */
export function offersAmbianceChoice(skin: string | null | undefined): boolean {
  return isCollectionId(skin) && COLLECTIONS[skin].variants.length > 1;
}

/**
 * 13-L1 — the appearance actually rendered for a stored (skin, variant) pair.
 * Pure and total: every stored combination maps to a shipped appearance
 * (contrat V1.1 § 3.10 bis, guarantee 3). Épure + `dark` gives `epure-light`,
 * never an absence and never Intemporel. Skins outside the collection
 * registry keep their own variant unchanged.
 */
export type Look = `${Skin}-${SkinVariant}`;

export function effectiveLook(skin: Skin, variant: SkinVariant): Look {
  if (isCollectionId(skin)) {
    const shipped = COLLECTIONS[skin].variants;
    return `${skin}-${shipped.includes(variant) ? variant : shipped[0]}`;
  }
  return `${skin}-${variant}`;
}

/** The variant half of `effectiveLook`, for renderers indexed by variant. */
export function effectiveVariant(skin: Skin, variant: SkinVariant): SkinVariant {
  return effectiveLook(skin, variant).slice(skin.length + 1) as SkinVariant;
}
