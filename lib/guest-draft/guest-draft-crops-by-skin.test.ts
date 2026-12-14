import { describe, expect, it } from "vitest";
import { updateGuestDraftV3, validateGuestDraftV3, type GuestDraftV3 } from "./guest-draft-v3";
import { guestDraftCollection } from "./guest-draft-transfer";
import { buildTransferredContent } from "./guest-transfer-plan";
import { CROP, HERO_LOCAL_ID, serverMediaId, transferableDraft } from "./guest-transfer-test-fixtures";
import { MEMORIAL_CONTENT_EDIT_TARGETS, authorizeMemorialEdit } from "@/lib/memorial/edit-authorization";
import { changedMemorialContentMutations } from "@/lib/memorial/edit-mutations";
import type { MemorialContent } from "@/types/memorial";

/** 13-L2 — parcours invité : double cadrage et collection dans le brouillon V3. */

const EPURE_CROP = { focalX: 0.5, focalY: 0, zoom: 0.9 };
const NOW = "2026-11-01T09:05:00.000Z";

function withHeroPlacement(draft: GuestDraftV3, placement: unknown): unknown {
  return {
    ...draft,
    photos: draft.photos.map((photo) => photo.localId === HERO_LOCAL_ID ? { ...photo, placement } : photo),
  };
}

describe("brouillon invité V3 — champs additifs 13-L2", () => {
  it("un brouillon V3 historique reste valide et se lit comme Intemporel", () => {
    const draft = transferableDraft({ galleryCount: 0 });
    expect(validateGuestDraftV3(draft).ok).toBe(true);
    expect("skinId" in draft).toBe(false);
    expect(guestDraftCollection(draft)).toBe(null);
  });

  it("mémorise le cadrage Épure à côté du cadrage Intemporel", () => {
    const draft = transferableDraft({ galleryCount: 0 });
    const value = withHeroPlacement(draft, { purpose: "hero", crop: CROP, cropsBySkin: { epure: EPURE_CROP } });
    const result = validateGuestDraftV3(value);
    expect(result.ok).toBe(true);
  });

  it("accepte les planchers exacts : Intemporel 0,85, Épure 0,86", () => {
    const draft = transferableDraft({ galleryCount: 0 });
    const value = withHeroPlacement(draft, {
      purpose: "hero",
      crop: { focalX: 0.5, focalY: 0.5, zoom: 0.85 },
      cropsBySkin: { epure: { focalX: 0.5, focalY: 0, zoom: 0.86 } },
    });
    expect(validateGuestDraftV3(value).ok).toBe(true);
  });

  for (const [label, placement] of [
    ["Intemporel sous 0,85", { purpose: "hero", crop: { focalX: 0.5, focalY: 0.5, zoom: 0.84 } }],
    ["Épure sous 0,86", { purpose: "hero", crop: CROP, cropsBySkin: { epure: { focalX: 0.5, focalY: 0, zoom: 0.85 } } }],
    ["clé inconnue", { purpose: "hero", crop: CROP, cropsBySkin: { intemporel: CROP } }],
    ["cropsBySkin null", { purpose: "hero", crop: CROP, cropsBySkin: null }],
    ["Épure null", { purpose: "hero", crop: CROP, cropsBySkin: { epure: null } }],
  ] as const) {
    it(`refuse : ${label}`, () => {
      const draft = transferableDraft({ galleryCount: 0 });
      expect(validateGuestDraftV3(withHeroPlacement(draft, placement)).ok).toBe(false);
    });
  }

  it("skinId : epure ou intemporel acceptés, autre valeur refusée", () => {
    const draft = transferableDraft({ galleryCount: 0 });
    expect(validateGuestDraftV3({ ...draft, skinId: "epure" }).ok).toBe(true);
    expect(validateGuestDraftV3({ ...draft, skinId: "intemporel" }).ok).toBe(true);
    expect(validateGuestDraftV3({ ...draft, skinId: null }).ok).toBe(true);
    expect(validateGuestDraftV3({ ...draft, skinId: "baroque" })).toEqual({ ok: false, reason: "invalid_configuration" });
  });

  it("updateGuestDraftV3 enregistre la collection et la conserve aux mises à jour suivantes", () => {
    const draft = transferableDraft({ galleryCount: 0 });
    const chosen = updateGuestDraftV3(draft, { now: NOW, skinId: "epure" });
    expect(chosen.ok && chosen.draft.skinId).toBe("epure");
    if (!chosen.ok) return;
    expect(guestDraftCollection(chosen.draft)).toBe("epure");
    const later = updateGuestDraftV3(chosen.draft, { now: "2026-11-01T09:06:00.000Z", language: "fr" });
    expect(later.ok && later.draft.skinId).toBe("epure");
  });
});

describe("transfert invité — les deux cadrages arrivent dans le contenu", () => {
  it("cropsBySkin est transféré avec la photo du Hero", () => {
    const draft = withHeroPlacement(transferableDraft({ galleryCount: 0 }), {
      purpose: "hero", crop: CROP, cropsBySkin: { epure: EPURE_CROP },
    }) as GuestDraftV3;
    const built = buildTransferredContent(draft, { [HERO_LOCAL_ID]: serverMediaId(0) });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const hero = (built.content as Record<string, unknown>).hero as Record<string, unknown>;
    expect(hero.photo).toEqual({ mediaId: serverMediaId(0), crop: CROP, cropsBySkin: { epure: EPURE_CROP } });
  });

  it("sans cadrage Épure, la forme transférée est la forme historique", () => {
    const built = buildTransferredContent(transferableDraft({ galleryCount: 0 }), { [HERO_LOCAL_ID]: serverMediaId(0) });
    const hero = built.ok ? (built.content as Record<string, unknown>).hero as Record<string, unknown> : null;
    expect(hero?.photo).toEqual({ mediaId: serverMediaId(0), crop: CROP });
  });

  it("le contenu transféré passe l'autorisation d'édition (cible hero.photo.cropsBySkin connue)", () => {
    expect(MEMORIAL_CONTENT_EDIT_TARGETS).toContain("hero.photo.cropsBySkin");
    const draft = withHeroPlacement(transferableDraft({ galleryCount: 0 }), {
      purpose: "hero", crop: CROP, cropsBySkin: { epure: EPURE_CROP },
    }) as GuestDraftV3;
    const built = buildTransferredContent(draft, { [HERO_LOCAL_ID]: serverMediaId(0) });
    if (!built.ok) throw new Error("build");
    const mutations = changedMemorialContentMutations({} as MemorialContent, built.content);
    expect(mutations.map((m) => m.target)).toContain("hero.photo.cropsBySkin");
    const context = { actor: "owner", status: "draft", firstPublicationExists: false, locks: { ceremony: "unknown" } } as const;
    expect(authorizeMemorialEdit(context, mutations)).toMatchObject({ decision: "ALLOW" });
  });
});
