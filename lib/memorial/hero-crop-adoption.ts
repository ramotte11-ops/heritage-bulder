import type { HeroCrop, HeroPhoto } from "@/types/hero";
import type { MemorialContent } from "@/types/memorial";
import type { HeroCrops } from "./artistic-trial-port";

/**
 * UX-H05 — a framing confirmed from « Mon style » while a rubrique stays open.
 *
 * That rubrique holds the whole content as it was when it opened, and saves it
 * whole: without this, its next save would put the previous framing back. The
 * adoption replaces, in what it sends, a framing that is still the previous
 * one. A framing changed by the screen itself is never touched.
 */
export interface HeroCropAdoption {
  mediaId: string;
  before: HeroCrops;
  after: HeroCrops;
}

function sameCrop(a: HeroCrop | null, b: HeroCrop | null): boolean {
  if (a === null || b === null) return a === b;
  return a.focalX === b.focalX && a.focalY === b.focalY && a.zoom === b.zoom;
}

/** Several confirmations over the same open screen count as one. */
export function mergeHeroCropAdoptions(previous: HeroCropAdoption | null, next: HeroCropAdoption): HeroCropAdoption {
  return previous !== null && previous.mediaId === next.mediaId ? { ...next, before: previous.before } : next;
}

export function withAdoptedHeroCrops(content: MemorialContent, adoption: HeroCropAdoption | null): MemorialContent {
  const hero = (content as { hero?: { photo?: HeroPhoto | null } }).hero;
  const photo = hero?.photo;
  if (adoption === null || !photo || photo.mediaId !== adoption.mediaId) return content;

  const epure = photo.cropsBySkin?.epure ?? null;
  const adoptsIntemporel = !sameCrop(adoption.before.intemporel, adoption.after.intemporel) && sameCrop(photo.crop, adoption.before.intemporel);
  const adoptsEpure = adoption.after.epure !== null && !sameCrop(adoption.before.epure, adoption.after.epure) && sameCrop(epure, adoption.before.epure);
  if (!adoptsIntemporel && !adoptsEpure) return content;

  return {
    ...content,
    hero: {
      ...hero,
      photo: {
        ...photo,
        ...(adoptsIntemporel ? { crop: adoption.after.intemporel } : {}),
        ...(adoptsEpure ? { cropsBySkin: { ...photo.cropsBySkin, epure: adoption.after.epure! } } : {}),
      },
    },
  } as MemorialContent;
}
