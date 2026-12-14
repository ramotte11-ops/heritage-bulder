import type { AllowedImageMimeType } from "@/config/media";
import type { CollectionId, SkinVariant } from "@/config/skins";
import type { DraftSaveResponse } from "@/lib/builder/draft-revision";
import type { HeroCrop, HeroCropsBySkin } from "@/types/hero";

export interface LocalPhotoSnapshot {
  localId: string;
  blob: Blob;
  mimeType: AllowedImageMimeType;
  width: number;
  height: number;
  crop: HeroCrop | null;
  /** 13-L2 — Épure's crop of the same photo, when the family set it. */
  cropsBySkin?: HeroCropsBySkin;
}

export interface PreparedLocalPhoto {
  blob: Blob;
  mimeType: AllowedImageMimeType;
  width: number;
  height: number;
  originalFilename: string | null;
  lastModified: number | null;
}

export type LocalPhotoSaveResponse = DraftSaveResponse & { photo?: LocalPhotoSnapshot };

export interface LocalHeroPhotoPort {
  initialPhoto: LocalPhotoSnapshot | null;
  savePreparedPhoto(photo: PreparedLocalPhoto, expectedRevision: number): Promise<LocalPhotoSaveResponse>;
  completePhoto(expectedRevision: number): Promise<DraftSaveResponse>;
}

export interface LocalHeroCropPort {
  photo: LocalPhotoSnapshot;
  /** 13-L2 — `cropsBySkin` omitted keeps the stored Épure crop untouched. */
  saveCrop(crop: HeroCrop, expectedRevision: number, cropsBySkin?: HeroCropsBySkin): Promise<DraftSaveResponse>;
  completeCrop(crop: HeroCrop, expectedRevision: number, cropsBySkin?: HeroCropsBySkin): Promise<DraftSaveResponse>;
  reopenPhoto(expectedRevision: number): Promise<DraftSaveResponse>;
}

export interface LocalHeroRevealPort {
  photo: LocalPhotoSnapshot & { crop: HeroCrop; readUrl: string };
  progress: number;
  /** 13-L2 — `choice` only in the multicollection parcours: the collection
   * and Épure's crop (prepositioning written when never set). */
  completeReveal(
    skinVariant: SkinVariant,
    expectedRevision: number,
    choice?: { skinId: CollectionId; cropsBySkin?: HeroCropsBySkin },
  ): Promise<DraftSaveResponse>;
  /** 13-L2 — « Ajuster la photo »: back to T07 with the same photo. */
  reopenCrop?(expectedRevision: number): Promise<DraftSaveResponse>;
}

export interface LocalGalleryPhotoSnapshot {
  localId: string;
  blob: Blob;
  mimeType: AllowedImageMimeType;
  width: number | null;
  height: number | null;
  caption: string | null;
}

export interface LocalGalleryEditorialItem {
  localId: string;
  caption: string | null;
}

export type LocalGallerySaveResponse = DraftSaveResponse & {
  photos?: LocalGalleryPhotoSnapshot[];
  photo?: LocalGalleryPhotoSnapshot;
};

/** IndexedDB-backed seam used by the existing Gallery workshop in guest mode. */
export interface LocalGalleryPort {
  initialPhotos: LocalGalleryPhotoSnapshot[];
  addPreparedPhoto(photo: PreparedLocalPhoto, expectedRevision: number): Promise<LocalGallerySaveResponse>;
  replacePreparedPhoto(localId: string, photo: PreparedLocalPhoto, expectedRevision: number): Promise<LocalGallerySaveResponse>;
  removePhoto(localId: string, expectedRevision: number): Promise<LocalGallerySaveResponse>;
  saveEditorial(items: readonly LocalGalleryEditorialItem[], expectedRevision: number): Promise<LocalGallerySaveResponse>;
  resolveStep(action: "continue" | "skip", expectedRevision: number): Promise<DraftSaveResponse>;
}
