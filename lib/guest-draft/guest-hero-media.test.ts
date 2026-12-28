import { describe, expect, it, vi } from "vitest";
import { createGuestDraftV3, createPreparedGuestDraftPhoto, updateGuestDraftV3, type GuestDraftPhotoAsset, type GuestDraftV3 } from "./guest-draft-v3";
import type { GuestDraftV3PhotoWriteResult, GuestDraftV3WriteResult } from "./guest-draft-v3-store";
import {
  completeGuestHeroCrop,
  completeGuestHeroPhoto,
  completeGuestHeroReveal,
  confirmGuestArtisticTrial,
  findGuestHeroReference,
  guestArtisticValues,
  guestHeroStepProgress,
  isGuestHeroRevealComplete,
  loadGuestHeroPhoto,
  reopenGuestHeroFrom,
  reopenGuestHeroPhoto,
  saveGuestHeroCrop,
  savePreparedGuestHeroPhoto,
  type GuestHeroMediaOptions,
} from "./guest-hero-media";
import { resolveGuestBuilderStage } from "./guest-builder-runtime";
import { readGuidedFlowState } from "@/lib/builder/guided-flow/hero-step";

// The refusals are proven on closed universes, whichever ones the PO has opened
// since (`config/artistic-catalogue.test.ts` holds that decision).
const opened = vi.hoisted(() => ({ universes: ["universel"] as string[] }));
vi.mock("@/config/artistic-catalogue", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/config/artistic-catalogue")>();
  return {
    ...real,
    isOpenToFamilies: (identity: import("@/config/artistic-catalogue").ArtisticIdentity) =>
      opened.universes.includes(identity.universe) && identity.stage !== "planned",
  };
});

const T0 = "2026-10-26T10:00:00.000Z";
const T1 = "2026-10-26T10:01:00.000Z";

function readyDraft(): GuestDraftV3 {
  const created = createGuestDraftV3({
    draftId: "guest-hero",
    transferKey: "guest-hero-transfer",
    now: T0,
    language: "fr",
    content: {
      hero: { displayName: "Jeanne", birth: null, death: null, shortPhrase: null, photo: null },
      guidedFlow: {
        T04: { status: "skipped" },
        A00: { status: "completed", answer: "no" },
        T05: { status: "skipped" },
      },
    } as never,
  });
  if (!created.ok) throw new Error(created.reason);
  return created.draft;
}

class HeroMemoryStore {
  draft = readyDraft();
  assets = new Map<string, GuestDraftPhotoAsset>();
  failNext: "quota_exceeded" | null = null;
  failSaveNext: "quota_exceeded" | null = null;

  async readPhoto(localId: string) {
    const asset = this.assets.get(localId);
    return asset === undefined
      ? { ok: false as const, reason: "photo_not_found" as const }
      : { ok: true as const, asset: structuredClone(asset) };
  }

  private current(expectedRevision: number) {
    return this.draft.revision === expectedRevision;
  }

  private failure(): GuestDraftV3PhotoWriteResult | null {
    if (this.failNext === null) return null;
    const reason = this.failNext;
    this.failNext = null;
    return { ok: false, reason };
  }

  async addPhoto(input: Parameters<typeof createPreparedGuestDraftPhoto>[0], expectedRevision: number, now: string): Promise<GuestDraftV3PhotoWriteResult> {
    const failed = this.failure();
    if (failed) return failed;
    if (!this.current(expectedRevision)) return { ok: false, reason: "revision_conflict" };
    const prepared = createPreparedGuestDraftPhoto(input);
    if (!prepared.ok) return prepared;
    const updated = updateGuestDraftV3(this.draft, { now, photos: [...this.draft.photos, prepared.reference] });
    if (!updated.ok) return updated;
    this.assets.set(prepared.asset.localId, structuredClone(prepared.asset));
    this.draft = updated.draft;
    return { ok: true, draft: structuredClone(this.draft) };
  }

  async replacePhoto(
    replacedLocalId: string,
    input: Omit<Parameters<typeof createPreparedGuestDraftPhoto>[0], "placement"> & { placement?: Parameters<typeof createPreparedGuestDraftPhoto>[0]["placement"] },
    expectedRevision: number,
    now: string,
  ): Promise<GuestDraftV3PhotoWriteResult> {
    const failed = this.failure();
    if (failed) return failed;
    if (!this.current(expectedRevision)) return { ok: false, reason: "revision_conflict" };
    const previous = this.draft.photos.find(({ localId }) => localId === replacedLocalId);
    if (previous === undefined) return { ok: false, reason: "photo_not_found" };
    const prepared = createPreparedGuestDraftPhoto({ ...input, placement: input.placement ?? previous.placement });
    if (!prepared.ok) return prepared;
    const updated = updateGuestDraftV3(this.draft, {
      now,
      photos: this.draft.photos.map((photo) => photo.localId === replacedLocalId ? prepared.reference : photo),
    });
    if (!updated.ok) return updated;
    this.assets.set(prepared.asset.localId, structuredClone(prepared.asset));
    this.draft = updated.draft;
    return { ok: true, draft: structuredClone(this.draft) };
  }

  async updatePhotoPlacement(localId: string, placement: GuestDraftV3["photos"][number]["placement"], expectedRevision: number, now: string): Promise<GuestDraftV3PhotoWriteResult> {
    if (!this.current(expectedRevision)) return { ok: false, reason: "revision_conflict" };
    const updated = updateGuestDraftV3(this.draft, {
      now,
      photos: this.draft.photos.map((photo) => photo.localId === localId ? { localId, placement } : photo),
    });
    if (!updated.ok) return updated;
    this.draft = updated.draft;
    return { ok: true, draft: structuredClone(this.draft) };
  }

  async save(draft: GuestDraftV3, expectedRevision: number | null): Promise<GuestDraftV3WriteResult> {
    if (this.failSaveNext !== null) {
      const reason = this.failSaveNext;
      this.failSaveNext = null;
      return { ok: false, reason };
    }
    if (expectedRevision === null || !this.current(expectedRevision)) return { ok: false, reason: "revision_conflict" };
    this.draft = structuredClone(draft);
    return { ok: true };
  }
}

function harness(store = new HeroMemoryStore()) {
  let snapshot = store.draft;
  let sequence = 0;
  const options = (): GuestHeroMediaOptions => ({
    store,
    getDraft: () => snapshot,
    acceptDraft: (draft) => {
      snapshot = draft;
      store.draft = draft;
    },
    createId: () => `local-${++sequence}`,
    now: () => T1,
  });
  return { store, options, draft: () => snapshot };
}

function prepared(bytes = [1, 2, 3, 4]) {
  return {
    blob: new Blob([new Uint8Array(bytes)], { type: "image/webp" }),
    mimeType: "image/webp" as const,
    width: 1600,
    height: 1200,
    originalFilename: "famille.jpg",
    lastModified: 123,
  };
}

describe("guest Hero local media", () => {
  it("stores a prepared Hero with reliable dimensions and no server media reference", async () => {
    const h = harness();
    const result = await savePreparedGuestHeroPhoto(h.options(), prepared(), 0);
    expect(result).toMatchObject({ status: "saved", revision: 1, photo: { localId: "local-1", width: 1600, height: 1200, crop: null } });
    expect(h.store.assets.get("local-1")).toMatchObject({
      source: { blobRole: "prepared_high_quality", dimensions: { status: "known", width: 1600, height: 1200 } },
    });
    expect(JSON.stringify(h.draft().content)).not.toMatch(/mediaId|memorialId/);
    expect(resolveGuestBuilderStage(h.draft())).toBe("heroPhoto");
  });

  it("persists T06, crop and T07 across a reload, then reaches the existing T08", async () => {
    const h = harness();
    await savePreparedGuestHeroPhoto(h.options(), prepared(), 0);
    await expect(completeGuestHeroPhoto(h.options(), 1)).resolves.toMatchObject({ status: "saved", revision: 2 });
    expect(resolveGuestBuilderStage(h.draft())).toBe("heroCrop");

    const crop = { focalX: 0.35, focalY: 0.7, zoom: 1.4 };
    await expect(saveGuestHeroCrop(h.options(), crop, 2)).resolves.toMatchObject({ status: "saved", revision: 3 });
    const reloaded = await loadGuestHeroPhoto(h.store, structuredClone(h.draft()));
    expect(reloaded).toMatchObject({ localId: "local-1", crop, width: 1600, height: 1200 });

    await expect(completeGuestHeroCrop(h.options(), crop, 3)).resolves.toMatchObject({ status: "saved", revision: 4 });
    expect(resolveGuestBuilderStage(h.draft())).toBe("heroReveal");
  });

  it("atomically persists the ambiance with T08, survives reload and stops before 2-C4", async () => {
    const h = harness();
    await savePreparedGuestHeroPhoto(h.options(), prepared(), 0);
    await completeGuestHeroPhoto(h.options(), 1);
    const crop = { focalX: 0.35, focalY: 0.7, zoom: 1.4 };
    await saveGuestHeroCrop(h.options(), crop, 2);
    await completeGuestHeroCrop(h.options(), crop, 3);
    const progressBefore = guestHeroStepProgress(h.draft());

    h.store.failSaveNext = "quota_exceeded";
    await expect(completeGuestHeroReveal(h.options(), "dark", 4)).rejects.toMatchObject({ reason: "quota_exceeded" });
    expect(h.draft().skinVariant).toBeNull();
    expect(readGuidedFlowState(h.draft().content).T08).toBeUndefined();

    await expect(completeGuestHeroReveal(h.options(), "dark", 4)).resolves.toMatchObject({
      status: "saved",
      revision: 5,
    });
    const reloaded = structuredClone(h.draft());
    expect(reloaded.skinVariant).toBe("dark");
    expect(readGuidedFlowState(reloaded.content).T08).toEqual({ status: "completed" });
    expect(isGuestHeroRevealComplete(reloaded)).toBe(true);
    expect(guestHeroStepProgress(reloaded)).toBeGreaterThan(progressBefore);
    expect(resolveGuestBuilderStage(reloaded)).toBe("postRevealPending");
    expect(JSON.stringify(reloaded)).not.toMatch(/mediaId|memorialId/);
  });

  it("blocks a stale reveal tab without partially changing ambiance or T08", async () => {
    const h = harness();
    await savePreparedGuestHeroPhoto(h.options(), prepared(), 0);
    await completeGuestHeroPhoto(h.options(), 1);
    const crop = { focalX: 0.5, focalY: 0.5, zoom: 1 };
    await saveGuestHeroCrop(h.options(), crop, 2);
    await completeGuestHeroCrop(h.options(), crop, 3);

    await expect(completeGuestHeroReveal(h.options(), "dark", 3)).resolves.toEqual({ status: "conflict" });
    expect(h.draft().skinVariant).toBeNull();
    expect(readGuidedFlowState(h.draft().content).T08).toBeUndefined();
  });

  it("keeps the previous asset on replacement and resets the new Hero crop", async () => {
    const h = harness();
    await savePreparedGuestHeroPhoto(h.options(), prepared([1]), 0);
    await completeGuestHeroPhoto(h.options(), 1);
    await saveGuestHeroCrop(h.options(), { focalX: 0.2, focalY: 0.8, zoom: 1.6 }, 2);
    await reopenGuestHeroPhoto(h.options(), 3);
    const replaced = await savePreparedGuestHeroPhoto(h.options(), prepared([9, 8]), 4);
    expect(replaced).toMatchObject({ status: "saved", photo: { localId: "local-2", crop: null } });
    expect(h.store.assets.has("local-1")).toBe(true);
    expect(h.store.assets.has("local-2")).toBe(true);
    expect(findGuestHeroReference(h.draft())).toMatchObject({ localId: "local-2", placement: { purpose: "hero", crop: null } });
  });

  it("preserves the last draft and asset on quota failure", async () => {
    const h = harness();
    await savePreparedGuestHeroPhoto(h.options(), prepared([1]), 0);
    const before = structuredClone(h.draft());
    h.store.failNext = "quota_exceeded";
    await expect(savePreparedGuestHeroPhoto(h.options(), prepared([2]), 1)).rejects.toMatchObject({ reason: "quota_exceeded" });
    expect(h.draft()).toEqual(before);
    expect(h.store.assets.size).toBe(1);
  });

  it("returns a blocking conflict for a stale tab", async () => {
    const h = harness();
    await savePreparedGuestHeroPhoto(h.options(), prepared(), 0);
    await expect(completeGuestHeroPhoto(h.options(), 0)).resolves.toEqual({ status: "conflict" });
    expect(h.draft().revision).toBe(1);
  });

  describe("QG 003 — reopenGuestHeroFrom (recovery)", () => {
    async function revealed() {
      const h = harness();
      const crop = { focalX: 0.2, focalY: 0.8, zoom: 1.6 };
      await savePreparedGuestHeroPhoto(h.options(), prepared([1]), 0);
      await completeGuestHeroPhoto(h.options(), 1);
      await completeGuestHeroCrop(h.options(), crop, 2);
      await completeGuestHeroReveal(h.options(), "dark", 3);
      expect(isGuestHeroRevealComplete(h.draft())).toBe(true);
      return { h, crop };
    }

    it("reopens at T08 only: crop, photo and ambiance stay, the reveal shows again", async () => {
      const { h, crop } = await revealed();
      const before = structuredClone(h.draft());
      await expect(reopenGuestHeroFrom(h.options(), "T08", 4)).resolves.toMatchObject({ status: "saved" });
      const flow = readGuidedFlowState(h.draft().content);
      expect(flow.T06?.status).toBe("completed");
      expect(flow.T07?.status).toBe("completed");
      expect(flow.T08).toBeUndefined();
      expect(h.draft().skinVariant).toBe("dark");
      expect(findGuestHeroReference(h.draft())).toMatchObject({ placement: { purpose: "hero", crop } });
      expect(h.draft().photos).toEqual(before.photos);
      expect(resolveGuestBuilderStage(h.draft())).toBe("heroReveal");
    });

    it("reopens at T06: clears the Hero marks from the photo on, never a photo or a text", async () => {
      const { h } = await revealed();
      const before = structuredClone(h.draft());
      await reopenGuestHeroFrom(h.options(), "T06", 4);
      const flow = readGuidedFlowState(h.draft().content);
      expect(flow.T06).toBeUndefined();
      expect(flow.T07).toBeUndefined();
      expect(flow.T08).toBeUndefined();
      expect(flow.A00).toEqual({ status: "completed", answer: "no" });
      expect(h.draft().photos).toEqual(before.photos);
      expect(h.store.assets.size).toBe(1);
      expect(h.draft().content).toMatchObject({ hero: { displayName: "Jeanne" } });
      expect(resolveGuestBuilderStage(h.draft())).toBe("heroPhoto");
    });

    it("refuses a stale tab without writing", async () => {
      const { h } = await revealed();
      const before = structuredClone(h.draft());
      await expect(reopenGuestHeroFrom(h.options(), "T07", 1)).resolves.toEqual({ status: "conflict" });
      expect(h.draft()).toEqual(before);
    });
  });
});

describe("13-L2 — double cadrage invité (port local)", () => {
  const crop = { focalX: 0.35, focalY: 0.7, zoom: 1.4 };
  const epure = { focalX: 0.5, focalY: 0, zoom: 0.9 };

  async function cropped() {
    const h = harness();
    await savePreparedGuestHeroPhoto(h.options(), prepared(), 0);
    await completeGuestHeroPhoto(h.options(), 1);
    return h;
  }

  it("mémorise les deux cadrages et les relit après rechargement", async () => {
    const h = await cropped();
    await expect(saveGuestHeroCrop(h.options(), crop, 2, { epure })).resolves.toMatchObject({ status: "saved", revision: 3 });
    const reloaded = await loadGuestHeroPhoto(h.store, structuredClone(h.draft()));
    expect(reloaded).toMatchObject({ crop, cropsBySkin: { epure } });
    await completeGuestHeroCrop(h.options(), crop, 3, { epure });
    expect(resolveGuestBuilderStage(h.draft())).toBe("heroReveal");
  });

  it("l'outil simple (cropsBySkin omis) ne supprime jamais le cadrage Épure", async () => {
    const h = await cropped();
    await saveGuestHeroCrop(h.options(), crop, 2, { epure });
    await saveGuestHeroCrop(h.options(), { ...crop, zoom: 1.2 }, 3);
    await completeGuestHeroCrop(h.options(), { ...crop, zoom: 1.2 }, 4);
    const reloaded = await loadGuestHeroPhoto(h.store, structuredClone(h.draft()));
    expect(reloaded).toMatchObject({ crop: { ...crop, zoom: 1.2 }, cropsBySkin: { epure } });
  });

  it("un brouillon historique reste sans cropsBySkin", async () => {
    const h = await cropped();
    await saveGuestHeroCrop(h.options(), crop, 2);
    const reloaded = await loadGuestHeroPhoto(h.store, structuredClone(h.draft()));
    expect(reloaded).not.toHaveProperty("cropsBySkin");
  });

  it("la révélation enregistre la collection et le cadrage Épure avec T08", async () => {
    const h = await cropped();
    await saveGuestHeroCrop(h.options(), crop, 2);
    await completeGuestHeroCrop(h.options(), crop, 3);
    await expect(completeGuestHeroReveal(h.options(), "light", 4, { skinId: "epure", cropsBySkin: { epure: { focalX: 0.5, focalY: 0, zoom: 1 } } }))
      .resolves.toMatchObject({ status: "saved" });
    expect(h.draft().skinId).toBe("epure");
    const reloaded = await loadGuestHeroPhoto(h.store, structuredClone(h.draft()));
    expect(reloaded).toMatchObject({ crop, cropsBySkin: { epure: { focalX: 0.5, focalY: 0, zoom: 1 } } });
  });

  it("révélation historique : la collection n'est pas écrite", async () => {
    const h = await cropped();
    await saveGuestHeroCrop(h.options(), crop, 2);
    await completeGuestHeroCrop(h.options(), crop, 3);
    await completeGuestHeroReveal(h.options(), "dark", 4);
    expect(h.draft()).not.toHaveProperty("skinId");
  });
});

describe("UX-H — confirmGuestArtisticTrial", () => {
  const CROP = { focalX: 0.35, focalY: 0.7, zoom: 1.4 };
  const NEW = { focalX: 0.5, focalY: 0.4, zoom: 2 };
  const EPURE = { skin: "epure", artisticUniverse: null, skinVariant: "light" } as const;

  async function framed() {
    const h = harness();
    await savePreparedGuestHeroPhoto(h.options(), prepared(), 0);
    await completeGuestHeroPhoto(h.options(), 1);
    await completeGuestHeroCrop(h.options(), CROP, 2);
    const request = (over = {}) => ({ expected: guestArtisticValues(h.draft()), choice: EPURE, crops: {}, completesReveal: true, ...over }) as Parameters<typeof confirmGuestArtisticTrial>[1];
    return { h, request };
  }
  const placement = (draft: GuestDraftV3) => findGuestHeroReference(draft)?.placement;

  it("writes the style, both framings and T08 in one revision", async () => {
    const { h, request } = await framed();
    await expect(confirmGuestArtisticTrial(h.options(), request({ crops: { epure: NEW } }), 3)).resolves.toMatchObject({ status: "saved", revision: 4 });
    expect(guestArtisticValues(h.draft())).toEqual(EPURE);
    expect(placement(h.draft())).toMatchObject({ crop: CROP, cropsBySkin: { epure: NEW } });
    expect(isGuestHeroRevealComplete(h.draft())).toBe(true);
    expect(h.store.assets.size).toBe(1);
  });

  it("records Épure's prepositioning when it has no framing yet, and an Intemporel framing alone", async () => {
    const { h, request } = await framed();
    await confirmGuestArtisticTrial(h.options(), request(), 3);
    expect(placement(h.draft())).toMatchObject({ crop: CROP, cropsBySkin: { epure: expect.objectContaining({ zoom: expect.any(Number) }) } });
    const epure = (placement(h.draft()) as { cropsBySkin?: object }).cropsBySkin;
    const intemporel = { ...EPURE, skin: "intemporel" } as const;
    await confirmGuestArtisticTrial(h.options(), request({ expected: EPURE, choice: intemporel, crops: { intemporel: NEW }, completesReveal: false }), 4);
    expect(placement(h.draft())).toMatchObject({ crop: NEW, cropsBySkin: epure });
  });

  it("changes nothing on a failed write, and the same confirmation can be repeated", async () => {
    const { h, request } = await framed();
    const before = structuredClone(h.draft());
    h.store.failSaveNext = "quota_exceeded";
    await expect(confirmGuestArtisticTrial(h.options(), request(), 3)).rejects.toMatchObject({ reason: "quota_exceeded" });
    expect(h.draft()).toEqual(before);
    await expect(confirmGuestArtisticTrial(h.options(), request(), 3)).resolves.toMatchObject({ status: "saved" });
  });

  it("tells a stale tab and a style changed meanwhile apart, and refuses every closed universe", async () => {
    const { h, request } = await framed();
    await expect(confirmGuestArtisticTrial(h.options(), request(), 1)).resolves.toEqual({ status: "conflict", on: "draft" });
    await expect(confirmGuestArtisticTrial(h.options(), request({ expected: { ...EPURE, skin: "intemporel", skinVariant: "dark" } }), 3)).resolves.toEqual({ status: "conflict", on: "identity" });
    for (const artisticUniverse of ["musulman", "juif", "chretien", "indien", "africain"]) {
      await expect(confirmGuestArtisticTrial(h.options(), request({ choice: { ...EPURE, artisticUniverse } }), 3)).rejects.toMatchObject({ reason: "artistic_identity_unavailable" });
    }
    expect(h.draft().revision).toBe(3);
  });

  it("keeps an opened universe on the browser draft", async () => {
    opened.universes = ["universel", "musulman"];
    try {
      const { h, request } = await framed();
      await expect(confirmGuestArtisticTrial(h.options(), request({ choice: { ...EPURE, artisticUniverse: "musulman" } }), 3)).resolves.toMatchObject({ status: "saved" });
      expect(h.draft().artisticUniverse).toBe("musulman");
    } finally {
      opened.universes = ["universel"];
    }
  });
});
