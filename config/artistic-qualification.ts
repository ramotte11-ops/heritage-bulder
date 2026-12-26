import type { ArtisticIdentity } from "@/config/artistic-catalogue";
import type { CollectionId } from "@/config/skins";

/**
 * UX-H — the local qualification of the six universes.
 *
 * What a workstation may open to try the whole path (gallery, trial, « Mon
 * style », publication) before a universe is open to families. Always null
 * here, and so in every build. `next dev` alone, started with
 * `HERITAGE_LOCAL_UNIVERSES=1`, reads `artistic-qualification.local.ts` in
 * its place (`localUniversesAlias`, next.config.ts): a build cannot contain
 * that file, whatever its environment says.
 */
export interface LocalQualification {
  /** What shows in the place of an identity that has no composition yet. */
  standIn(collection: CollectionId): Pick<ArtisticIdentity, "stage" | "thumbnail" | "heroComposition">;
}

export const LOCAL_QUALIFICATION: LocalQualification | null = null;
