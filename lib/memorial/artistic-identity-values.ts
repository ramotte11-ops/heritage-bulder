import { isStoredUniverse } from "@/config/artistic-catalogue";
import { isCollectionId } from "@/config/skins";
import type { ArtisticIdentityValues } from "@/lib/adapters/memorial-edit-repository";
import { resolveSkinVariantRuntime } from "@/lib/memorial/skin-runtime";

/** What a confirmation sends crosses the network: every value is re-validated,
 * and only these three fields are ever read. */
export function artisticIdentityValues(raw: unknown): ArtisticIdentityValues {
  const { skin, artisticUniverse, skinVariant } = (raw ?? {}) as Record<string, unknown>;
  const variant = resolveSkinVariantRuntime(skinVariant);
  if (!isCollectionId(skin) || (artisticUniverse !== null && !isStoredUniverse(artisticUniverse)) || variant.status !== "resolved") {
    throw new Error("Unsupported artistic identity.");
  }
  return { skin, artisticUniverse, skinVariant: variant.variant };
}
