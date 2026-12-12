import type { MemorialType } from "./memorial";
import type { Skin } from "./skins";

/**
 * An Offer is what a customer actually buys — a HERITAGE product
 * configuration value, never a database table (same reasoning as
 * `Skin`/`MemorialType`/`Language`: it is a product rule, not
 * transactional data — see supabase/README.md).
 *
 * Mission 006's model, validated before implementation:
 *
 *   Offer      -> determines MemorialType, determines AllowedSkins
 *   Entitlement -> the right acquired on one Offer (config/entitlements.ts
 *                 + types/entitlement.ts's `offerId`) — never stores a
 *                 skin itself.
 *   Memorial   -> stores the skin actually selected
 *                 (types/memorial.ts's `skin`), which must belong to
 *                 `OFFERS[entitlement.offerId].allowedSkins` — validated
 *                 in application code (lib/entitlement/), never in SQL.
 *
 * `allowedSkins` is deliberately an array, not a single value: V1 ships
 * exactly one skin per offer, but nothing here limits it to one.
 * Growing a culture to 2 or 3 skins tomorrow is only ever an edit to
 * this array (plus, the first time a literally new skin id appears, an
 * additive migration widening `memorials.skin_id`'s CHECK) — never a
 * change to this type, to `Entitlement`, or to the Builder.
 *
 * Deliberately independent of any sales channel: nothing here (or
 * anywhere this type is used) references Etsy. See
 * config/entitlements.ts's `EntitlementSource` for where the channel
 * itself is represented.
 */

// V1 segmentation (QG/PO doctrine, superseding Mission 006's original
// five-offer wedding-derived split): Intemporel / Musulman / Juif /
// Hindou. `occidental` -> `intemporel`, `arabe`/`maghreb` -> `musulman`,
// `indien` -> `hindou`, `juif` unchanged, `africain` retired from V1
// (no code or persisted data referenced it beyond this config and its
// own CHECK constraint — see the segmentation-correction migration).
export const OFFER_IDS = ["intemporel", "musulman", "juif", "hindou"] as const;

export type OfferId = (typeof OFFER_IDS)[number];

export interface OfferDefinition {
  memorialType: MemorialType;
  /** Non-empty. The set of skins this offer grants access to — see this
   * file's docstring for why it's an array rather than a single skin. */
  allowedSkins: readonly Skin[];
  /** 13-L1 — the TECHNICAL value used when a memorial is created and no
   * collection has been chosen yet (activation, free creation). Always a
   * member of `allowedSkins`. It never overwrites a collection already
   * chosen (14-MC-02) and never imposes a choice on the family: the
   * collection is chosen in the Builder (contrat V1.1 § 3.11). */
  defaultSkin: Skin;
}

export const OFFERS: Record<OfferId, OfferDefinition> = {
  // 13-L1: one offer, one price, two artistic collections (avenant V1.2
  // art. 2). Épure availability to new choices: lib/memorial/collection-access.ts.
  intemporel: { memorialType: "person", allowedSkins: ["intemporel", "epure"], defaultSkin: "intemporel" },
  musulman: { memorialType: "person", allowedSkins: ["musulman"], defaultSkin: "musulman" },
  juif: { memorialType: "person", allowedSkins: ["juif"], defaultSkin: "juif" },
  hindou: { memorialType: "person", allowedSkins: ["hindou"], defaultSkin: "hindou" },
};
