import type { CollectionId } from "@/config/skins";
import { artisticIdentity, type ArtisticThumbnail } from "@/config/artistic-catalogue";
import type { TranslationKey } from "@/lib/i18n/keys";

/**
 * 13-L2 — what the Builder's selector says of each collection. A new
 * collection adds its card here; everything else comes from the existing
 * registries (`COLLECTIONS`, `OFFERS`, `SECTION_RENDERERS`). A card never
 * offers a collection: `builderCollectionChoices` alone decides.
 */
export const COLLECTION_CARDS: Readonly<
  Record<
    CollectionId,
    { name: TranslationKey; text: TranslationKey; looks: TranslationKey; art: ArtisticThumbnail }
  >
> = {
  intemporel: {
    name: "hero.collectionIntemporel",
    text: "hero.selectionIntemporelText",
    looks: "hero.selectionLightAndDark",
    art: artisticIdentity("intemporel-universel").thumbnail!,
  },
  epure: {
    name: "hero.collectionEpure",
    text: "hero.selectionEpureText",
    looks: "hero.selectionLightOnly",
    art: artisticIdentity("epure-universel").thumbnail!,
  },
};
