import type { ArtisticIdentityId } from "@/config/artistic-catalogue";
import type { SectionId } from "@/config/sections";
import type { Skin, SkinVariant } from "@/config/skins";

/**
 * COR-01 — the paper's own tone, under a decor that has not arrived yet.
 *
 * The deck behind the cards is near-black: on a slow connection, a light
 * rubrique waiting for its paper showed dark ink on black. Tones measured on
 * the Masters (median of their centre). The Masters are opaque and the tone
 * stays clear of the card's rounded edge (MemorialCards.module.css): nothing
 * of it remains once the decor is drawn.
 */
const IVORY = "#f4dfc8";
const NIGHT = "#301c0e";
const PETROL = "#001a20";
const WHITE = "#faf8f6";
const SLATE = "#1c333f";
const CREAM = "#fcf4ea";

export function decorGround(
  sectionId: SectionId,
  { skin, skinVariant, artisticIdentity }: { skin: Skin | null; skinVariant: SkinVariant; artisticIdentity?: ArtisticIdentityId },
): string | undefined {
  // The Intemporel Hero's artwork is worn through in places: what shows there is part of it.
  if (sectionId === "hero" && skin !== "epure") return undefined;
  if (artisticIdentity !== undefined) {
    // A cultural Intemporel reads light on dark, like the deck itself — except the relatives' words.
    return skin === "epure" || sectionId === "testimonials" ? CREAM : undefined;
  }
  if (skin === "epure") return sectionId === "story" ? SLATE : WHITE;
  if (sectionId === "story") return skinVariant === "light" ? PETROL : IVORY;
  return skinVariant === "light" || sectionId === "video" ? IVORY : NIGHT;
}
