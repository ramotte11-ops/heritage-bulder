import type { StoredUniverse } from "@/config/artistic-catalogue";
import type { AllowedImageMimeType } from "@/config/media";
import { COLLECTIONS, type CollectionId, type SkinVariant } from "@/config/skins";
import type { DraftSaveResponse } from "@/lib/builder/draft-revision";
import { readGuidedFlowState, resolveHeroFlowState } from "@/lib/builder/guided-flow/hero-step";
import { builderProgress } from "@/lib/builder/guided-flow/human-steps";
import { writeGuidedFlowState } from "@/lib/builder/guided-flow/flow-state";
import type { LocalPhotoSnapshot, PreparedLocalPhoto } from "@/lib/media/local-photo";
import { GUEST_BUILDER_V1_SKIN } from "@/config/guest-builder";
import { canUseArtisticIdentity } from "@/lib/memorial/artistic-choices";
import type { ArtisticConfirmRequest, ArtisticConfirmResult } from "@/lib/memorial/artistic-trial-port";
import { readHero } from "@/lib/memorial/hero";
import { EPURE_DEFAULT_HERO_CROP } from "@/lib/memorial/hero-crop-geometry";
import type { HeroCrop, HeroCropsBySkin } from "@/types/hero";
import {
  updateGuestDraftV3,
  type GuestDraftPhotoAsset,
  type GuestDraftPhotoPlacement,
  type GuestDraftV3,
} from "./guest-draft-v3";
import type { GuestDraftV3PhotoWriteResult, GuestDraftV3Store, GuestDraftV3WriteResult } from "./guest-draft-v3-store";

export type GuestHeroMediaStore = Pick<
  GuestDraftV3Store,
  "readPhoto" | "addPhoto" | "replacePhoto" | "updatePhotoPlacement" | "save"
>;

export class GuestHeroMediaError extends Error {
  constructor(readonly reason: string) {
    super(`Guest Hero media operation failed: ${reason}`);
    this.name = "GuestHeroMediaError";
  }
}

export interface GuestHeroMediaOptions {
  store: GuestHeroMediaStore;
  getDraft(): GuestDraftV3;
  acceptDraft(draft: GuestDraftV3): void;
  createId(): string;
  now(): string;
}

export function findGuestHeroReference(draft: GuestDraftV3) {
  return draft.photos.find(({ placement }) => placement.purpose === "hero") ?? null;
}

export function isGuestHeroPhotoComplete(draft: GuestDraftV3): boolean {
  return findGuestHeroReference(draft) !== null && readGuidedFlowState(draft.content).T06?.status === "completed";
}

export function isGuestHeroCropComplete(draft: GuestDraftV3): boolean {
  const hero = findGuestHeroReference(draft);
  return hero?.placement.purpose === "hero"
    && hero.placement.crop !== null
    && readGuidedFlowState(draft.content).T07?.status === "completed";
}

export function isGuestHeroRevealComplete(draft: GuestDraftV3): boolean {
  return draft.skinVariant !== null
    && isGuestHeroCropComplete(draft)
    && readGuidedFlowState(draft.content).T08?.status === "completed";
}

/** The route's own Hero flow state (`resolveHeroFlowState`: T03/T04
 * derived from the Hero content), with only T06-T08 read from the local
 * Hero contract — QG 005-B: the same progress the authenticated route
 * shows for the same answers. */
export function guestHeroStepProgress(draft: GuestDraftV3): number {
  const flow = resolveHeroFlowState(draft.content, readHero(draft.content));
  if (isGuestHeroPhotoComplete(draft)) flow.T06 = { status: "completed" };
  else delete flow.T06;
  if (isGuestHeroCropComplete(draft)) flow.T07 = { status: "completed" };
  else delete flow.T07;
  if (isGuestHeroRevealComplete(draft)) flow.T08 = { status: "completed" };
  else delete flow.T08;
  return builderProgress(flow);
}

function snapshot(asset: GuestDraftPhotoAsset, crop: HeroCrop | null, cropsBySkin?: HeroCropsBySkin): LocalPhotoSnapshot {
  if (asset.source.dimensions.status !== "known") throw new GuestHeroMediaError("unknown_dimensions");
  return {
    localId: asset.localId,
    blob: asset.blob,
    mimeType: asset.source.mimeType,
    width: asset.source.dimensions.width,
    height: asset.source.dimensions.height,
    crop,
    ...(cropsBySkin === undefined ? {} : { cropsBySkin }),
  };
}

export async function loadGuestHeroPhoto(
  store: GuestHeroMediaStore,
  draft: GuestDraftV3,
): Promise<LocalPhotoSnapshot | null> {
  const reference = findGuestHeroReference(draft);
  if (reference === null || reference.placement.purpose !== "hero") return null;
  const read = await store.readPhoto(reference.localId);
  if (!read.ok) throw new GuestHeroMediaError(read.reason);
  return snapshot(read.asset, reference.placement.crop, reference.placement.cropsBySkin);
}

function savedResponse(draft: GuestDraftV3): DraftSaveResponse {
  return { status: "saved", updatedAt: draft.updatedAt, revision: draft.revision };
}

function photoFailure(result: Extract<GuestDraftV3PhotoWriteResult, { ok: false }>): DraftSaveResponse {
  if (result.reason === "revision_conflict") return { status: "conflict" };
  throw new GuestHeroMediaError(result.reason);
}

function draftFailure(result: Extract<GuestDraftV3WriteResult, { ok: false }>): DraftSaveResponse {
  if (result.reason === "revision_conflict") return { status: "conflict" };
  throw new GuestHeroMediaError(result.reason);
}

export async function savePreparedGuestHeroPhoto(
  options: GuestHeroMediaOptions,
  prepared: PreparedLocalPhoto,
  expectedRevision: number,
): Promise<DraftSaveResponse & { photo?: LocalPhotoSnapshot }> {
  const current = options.getDraft();
  if (current.revision !== expectedRevision) return { status: "conflict" };
  const previous = findGuestHeroReference(current);
  const localId = options.createId();
  const media = {
    localId,
    blob: prepared.blob,
    mimeType: prepared.mimeType,
    width: prepared.width,
    height: prepared.height,
    originalFilename: prepared.originalFilename,
    lastModified: prepared.lastModified,
  };
  const result = previous === null
    ? await options.store.addPhoto({ ...media, placement: { purpose: "hero", crop: null } }, expectedRevision, options.now())
    : await options.store.replacePhoto(previous.localId, {
        ...media,
        placement: { purpose: "hero", crop: null },
      }, expectedRevision, options.now());
  if (!result.ok) return photoFailure(result);
  options.acceptDraft(result.draft);
  return {
    ...savedResponse(result.draft),
    photo: {
      localId,
      blob: prepared.blob,
      mimeType: prepared.mimeType,
      width: prepared.width,
      height: prepared.height,
      crop: null,
    },
  };
}

async function saveDraftUpdate(
  options: GuestHeroMediaOptions,
  expectedRevision: number,
  update: (draft: GuestDraftV3) => GuestDraftV3 | null,
): Promise<DraftSaveResponse> {
  const current = options.getDraft();
  if (current.revision !== expectedRevision) return { status: "conflict" };
  const next = update(current);
  if (next === null) throw new GuestHeroMediaError("invalid_photo");
  const result = await options.store.save(next, expectedRevision);
  if (!result.ok) return draftFailure(result);
  options.acceptDraft(next);
  return savedResponse(next);
}

/** 13-L2 — the Hero placement for a new crop. `cropsBySkin` omitted keeps the
 * stored Épure crop (the single Intemporel tool never erases it). */
function heroPlacement(
  current: GuestDraftPhotoPlacement,
  crop: HeroCrop,
  cropsBySkin: HeroCropsBySkin | undefined,
): GuestDraftPhotoPlacement {
  const kept = cropsBySkin ?? (current.purpose === "hero" ? current.cropsBySkin : undefined);
  return kept === undefined || Object.keys(kept).length === 0
    ? { purpose: "hero", crop }
    : { purpose: "hero", crop, cropsBySkin: kept };
}

function updateFlowAndCrop(
  draft: GuestDraftV3,
  now: string,
  step: "T06" | "T07",
  crop?: HeroCrop,
  cropsBySkin?: HeroCropsBySkin,
): GuestDraftV3 | null {
  const hero = findGuestHeroReference(draft);
  if (hero === null || hero.placement.purpose !== "hero") return null;
  const content = writeGuidedFlowState(draft.content, {
    ...readGuidedFlowState(draft.content),
    [step]: { status: "completed" },
  });
  const updated = updateGuestDraftV3(draft, {
    now,
    content,
    photos: crop === undefined
      ? draft.photos
      : draft.photos.map((photo) => photo.localId === hero.localId
          ? { localId: photo.localId, placement: heroPlacement(photo.placement, crop, cropsBySkin) }
          : photo),
  });
  return updated.ok ? updated.draft : null;
}

export function completeGuestHeroPhoto(options: GuestHeroMediaOptions, expectedRevision: number) {
  return saveDraftUpdate(options, expectedRevision, (draft) => updateFlowAndCrop(draft, options.now(), "T06"));
}

export async function saveGuestHeroCrop(
  options: GuestHeroMediaOptions,
  crop: HeroCrop,
  expectedRevision: number,
  cropsBySkin?: HeroCropsBySkin,
): Promise<DraftSaveResponse> {
  const current = options.getDraft();
  if (current.revision !== expectedRevision) return { status: "conflict" };
  const hero = findGuestHeroReference(current);
  if (hero === null) throw new GuestHeroMediaError("photo_not_found");
  const result = await options.store.updatePhotoPlacement(
    hero.localId,
    heroPlacement(hero.placement, crop, cropsBySkin),
    expectedRevision,
    options.now(),
  );
  if (!result.ok) return photoFailure(result);
  options.acceptDraft(result.draft);
  return savedResponse(result.draft);
}

export function completeGuestHeroCrop(
  options: GuestHeroMediaOptions,
  crop: HeroCrop,
  expectedRevision: number,
  cropsBySkin?: HeroCropsBySkin,
) {
  return saveDraftUpdate(options, expectedRevision, (draft) => updateFlowAndCrop(draft, options.now(), "T07", crop, cropsBySkin));
}

/**
 * T08 — the family's ambiance and, 13-L2, its collection. `skinId` omitted
 * keeps the stored collection (historical callers); `cropsBySkin` written
 * at confirmation fixes Épure's prepositioning as the family's own crop.
 */
export function completeGuestHeroReveal(
  options: GuestHeroMediaOptions,
  skinVariant: SkinVariant,
  expectedRevision: number,
  choice: { skinId?: CollectionId; artisticUniverse?: StoredUniverse | null; cropsBySkin?: HeroCropsBySkin } = {},
) {
  return saveDraftUpdate(options, expectedRevision, (draft) => {
    if (!isGuestHeroCropComplete(draft)) return null;
    const content = writeGuidedFlowState(draft.content, {
      ...readGuidedFlowState(draft.content),
      T08: { status: "completed" },
    });
    const hero = findGuestHeroReference(draft);
    if (hero === null || hero.placement.purpose !== "hero" || hero.placement.crop === null) return null;
    const { crop } = hero.placement;
    const updated = updateGuestDraftV3(draft, {
      now: options.now(),
      skinVariant,
      ...(choice.skinId === undefined ? {} : { skinId: choice.skinId }),
      ...(choice.artisticUniverse === undefined ? {} : { artisticUniverse: choice.artisticUniverse }),
      content,
      ...(choice.cropsBySkin === undefined ? {} : {
        photos: draft.photos.map((photo) => photo.localId === hero.localId
          ? { localId: photo.localId, placement: heroPlacement(photo.placement, crop, choice.cropsBySkin) }
          : photo),
      }),
    });
    return updated.ok ? updated.draft : null;
  });
}

/** The artistic identity a guest draft stores, with the V1 defaults of one
 * that never chose. */
export function guestArtisticValues(draft: GuestDraftV3): ArtisticConfirmRequest["expected"] {
  return {
    skin: draft.skinId ?? GUEST_BUILDER_V1_SKIN,
    artisticUniverse: draft.artisticUniverse ?? null,
    skinVariant: draft.skinVariant ?? "light",
  };
}

/**
 * UX-H — the confirmation of a trial in the guest draft: style, ambiance,
 * framings adjusted meanwhile and, from the first reveal, T08 — in ONE local
 * write, or nothing. The identity must be open to an anonymous family.
 */
export async function confirmGuestArtisticTrial(
  options: GuestHeroMediaOptions,
  { expected, choice, crops, completesReveal }: ArtisticConfirmRequest,
  expectedRevision: number,
): Promise<ArtisticConfirmResult> {
  const stored = guestArtisticValues(options.getDraft());
  const unchanged = (Object.keys(stored) as (keyof typeof stored)[]).every((key) => stored[key] === choice[key]);
  if (!unchanged) {
    if ((Object.keys(stored) as (keyof typeof stored)[]).some((key) => stored[key] !== expected[key])) {
      return { status: "conflict", on: "identity" };
    }
    if (!canUseArtisticIdentity(choice.skin, choice.artisticUniverse, { ownerId: null })) {
      throw new GuestHeroMediaError("artistic_identity_unavailable");
    }
  }

  const result = await saveDraftUpdate(options, expectedRevision, (draft) => {
    const hero = findGuestHeroReference(draft);
    if (!isGuestHeroCropComplete(draft) || hero === null || hero.placement.purpose !== "hero" || hero.placement.crop === null) return null;
    // Épure chosen without a framing of its own: its prepositioning is recorded.
    const epure = crops.epure ?? hero.placement.cropsBySkin?.epure
      ?? (COLLECTIONS[choice.skin as CollectionId].family === "epure" ? EPURE_DEFAULT_HERO_CROP : null);
    const placement = heroPlacement(hero.placement, crops.intemporel ?? hero.placement.crop, epure === null ? undefined : { epure });
    const updated = updateGuestDraftV3(draft, {
      now: options.now(),
      skinId: choice.skin as CollectionId,
      artisticUniverse: choice.artisticUniverse,
      skinVariant: choice.skinVariant,
      ...(completesReveal
        ? { content: writeGuidedFlowState(draft.content, { ...readGuidedFlowState(draft.content), T08: { status: "completed" } }) }
        : {}),
      photos: draft.photos.map((photo) => (photo.localId === hero.localId ? { localId: photo.localId, placement } : photo)),
    });
    return updated.ok ? updated.draft : null;
  });
  if (result.status === "conflict") return { status: "conflict", on: "draft" };
  return result;
}

export function reopenGuestHeroPhoto(options: GuestHeroMediaOptions, expectedRevision: number) {
  return saveDraftUpdate(options, expectedRevision, (draft) => {
    const flow = readGuidedFlowState(draft.content);
    delete flow.T06;
    const updated = updateGuestDraftV3(draft, {
      now: options.now(),
      content: writeGuidedFlowState(draft.content, flow),
    });
    return updated.ok ? updated.draft : null;
  });
}

/** The Hero steps, in order (T06 photo, T07 crop, T08 reveal). */
export const GUEST_HERO_STEPS = ["T06", "T07", "T08"] as const;
export type GuestHeroStep = (typeof GUEST_HERO_STEPS)[number];

/**
 * QG 003 — recovery: reopens the Hero flow at `from` by clearing ONLY the
 * completion marks of that step and the Hero steps after it, so the family
 * is brought back to a screen that can render. Nothing else changes: texts,
 * answers, photos, crop and skin variant stay in the draft, and the steps
 * after T08 keep their marks (the family returns to where it was once the
 * Hero is redone). Never deletes a photo.
 */
export function reopenGuestHeroFrom(options: GuestHeroMediaOptions, from: GuestHeroStep, expectedRevision: number) {
  return saveDraftUpdate(options, expectedRevision, (draft) => {
    const flow = readGuidedFlowState(draft.content);
    for (const step of GUEST_HERO_STEPS.slice(GUEST_HERO_STEPS.indexOf(from))) delete flow[step];
    const updated = updateGuestDraftV3(draft, {
      now: options.now(),
      content: writeGuidedFlowState(draft.content, flow),
    });
    return updated.ok ? updated.draft : null;
  });
}

/** Compile-time guard: guest prepared media only admits the repository image allowlist. */
export type GuestHeroPreparedMimeType = AllowedImageMimeType;
