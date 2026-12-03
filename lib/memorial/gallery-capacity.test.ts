import { describe, expect, it } from "vitest";
import { GALLERY_COMPOSITION_CAP } from "@/config/media";
import { addGalleryMedia, galleryPlacesLeft, moveGalleryMedia, removeGalleryMedia, replaceGalleryMedia, setGalleryCaption } from "./gallery-content";

/** 10-B3-A — 500 photographs (Hero excluded), any offer, from the preparation on. */
const id = (n: number) => `b0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const gallery = (n: number) => ({ items: Array.from({ length: n }, (_, i) => ({ mediaId: id(i), caption: null })) });

describe("gallery composition capacity", () => {
  it("is 500 and mirrors the database setting (HD414)", () => {
    expect(GALLERY_COMPOSITION_CAP).toBe(500);
  });
  it("adds up to the 500th photograph, refuses the 501st", () => {
    expect(addGalleryMedia(gallery(499), id(9999)).ok).toBe(true);
    expect(addGalleryMedia(gallery(500), id(9999))).toEqual({ ok: false, reason: "full" });
  });
  it("at 500 and above (historical), replacing, reordering, captioning and removing stay possible", () => {
    for (const g of [gallery(500), gallery(520)]) {
      expect(replaceGalleryMedia(g, id(3), id(9999)).ok).toBe(true);
      expect(moveGalleryMedia(g, id(3), 1).ok).toBe(true);
      expect(setGalleryCaption(g, id(3), "Souvenir").ok).toBe(true);
      expect(removeGalleryMedia(g, id(3)).items).toHaveLength(g.items.length - 1);
      expect(addGalleryMedia(g, id(9999))).toEqual({ ok: false, reason: "full" });
    }
  });
  it("counts the places left, never negative", () => {
    expect(galleryPlacesLeft(gallery(0))).toBe(500);
    expect(galleryPlacesLeft(gallery(499))).toBe(1);
    expect(galleryPlacesLeft(gallery(520))).toBe(0);
  });
});
