import type { CollectionId } from "@/config/skins";
import type { OfferingsEngineComposition, OfferingsV1Ink } from "@/config/symbolic-offerings-v1-tokens";

/**
 * 13-B.10 — les Gestes symboliques d'un univers culturel dans une collection.
 * Des données pour l'unique moteur `SymbolicOfferingsV1` : ni état, ni
 * animation, ni règle d'enregistrement.
 */
export interface OfferingsCulturalComposition {
  id: `${CollectionId}-${string}`;
  collection: CollectionId;
  ink: OfferingsV1Ink;
  /** Teinte du voile de la transition A : le papier de la composition. */
  veil: string;
  mobile: OfferingsEngineComposition;
  desktop: OfferingsEngineComposition;
}
