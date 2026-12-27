import { artisticIdentityOf, contributionsCompositionOf, videoCompositionOf } from "@/config/artistic-catalogue";
import type { ContributionsComposition } from "@/config/contributions-compositions/types";
import type { VideoComposition } from "@/config/video-compositions/types";

/** The two stored values of the tribute's artistic identity. */
export interface StepPreviewIdentity {
  skin?: string | null;
  artisticUniverse?: string | null;
}

/**
 * 13-B.13 — the look of a preview shown INSIDE a step (Vidéo, Contributions):
 * the identity the family already chose, through the props the full preview
 * and the published page use. No second engine, nothing written. Without a
 * known identity the step keeps its universal illustration.
 */
export function stepPreviewIdentity({ skin, artisticUniverse }: StepPreviewIdentity): {
  epure: boolean;
  video: VideoComposition | null;
  contributions: ContributionsComposition | null;
} {
  const identity = artisticIdentityOf(skin, artisticUniverse);
  return identity === null
    ? { epure: false, video: null, contributions: null }
    : { epure: identity.collection === "epure", video: videoCompositionOf(identity), contributions: contributionsCompositionOf(identity) };
}
