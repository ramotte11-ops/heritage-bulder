import { describe, expect, it, vi } from "vitest";
import { loadPreviewContributions, previewReadsRealContributions, startPreviewContributions } from "./preview-contributions";
import type { AssembledMemorial } from "@/lib/memorial/assembly/assemble-memorial";

const withContributions = { status: "assembled", sections: [{ rendererKey: "HeroEpure" }, { rendererKey: "ContributionsV1Section" }] } as unknown as AssembledMemorial;
const withoutContributions = { status: "assembled", sections: [{ rendererKey: "HeroEpure" }] } as unknown as AssembledMemorial;
const published = { slug: "test-recette-a15", firstPublishedAt: "2026-12-01T10:00:00Z" };
const INITIAL = { categories: { condolences: true, stories: true, photos: true }, total: 2, items: [], sceneExtras: [], complete: true, nextCursor: null };

/** 13-L6 R11 — un hommage, un contenu, plusieurs habillages. */
describe("aperçu privé — contributions réelles d'un hommage publié", () => {
  it("un hommage publié lit ses contributions réelles par la lecture publique (quelle que soit la collection)", async () => {
    const read = vi.fn().mockResolvedValue(INITIAL);
    expect(await loadPreviewContributions(published, withContributions, { publicReadReady: true, read })).toEqual({ slug: "test-recette-a15", initial: INITIAL });
    expect(read).toHaveBeenCalledWith("test-recette-a15");
  });

  it("jamais publié : aucune lecture, la démonstration M7 reste (O10)", async () => {
    const read = vi.fn();
    expect(await loadPreviewContributions({ slug: "brouillon", firstPublishedAt: null }, withContributions, { publicReadReady: true, read })).toBeUndefined();
    expect(await loadPreviewContributions({ slug: null, firstPublishedAt: null }, withContributions, { publicReadReady: true, read })).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
  });

  it("lecture en échec : jamais de démonstration à la place du contenu réel", async () => {
    const failing = vi.fn().mockRejectedValue(new Error("down"));
    expect(await loadPreviewContributions(published, withContributions, { publicReadReady: true, read: failing })).toEqual({ slug: "test-recette-a15", initial: null });
    const empty = vi.fn().mockResolvedValue(null);
    expect(await loadPreviewContributions(published, withContributions, { publicReadReady: true, read: empty })).toEqual({ slug: "test-recette-a15", initial: null });
  });

  it("rubrique absente de l'assemblage ou lecture publique fermée : aucune lecture", async () => {
    const read = vi.fn();
    expect(previewReadsRealContributions(published, withoutContributions, true)).toBe(false);
    expect(previewReadsRealContributions(published, withContributions, false)).toBe(false);
    expect(await loadPreviewContributions(published, withoutContributions, { publicReadReady: true, read })).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
  });
});

/** 13-L6 R13 — la lecture ne s'ajoute plus à la fin de l'assemblage. */
describe("aperçu privé — lecture des contributions en parallèle de l'assemblage", () => {
  it("démarre dès que l'hommage est connu, avant l'assemblage", async () => {
    const read = vi.fn().mockResolvedValue(INITIAL);
    const started = startPreviewContributions(published, { publicReadReady: true, read });
    expect(read).toHaveBeenCalledWith("test-recette-a15");
    expect(await started.settle(withContributions)).toEqual({ slug: "test-recette-a15", initial: INITIAL });
  });

  it("rubrique absente de l'assemblage : le résultat lu n'est pas rendu", async () => {
    const read = vi.fn().mockResolvedValue(INITIAL);
    expect(await startPreviewContributions(published, { publicReadReady: true, read }).settle(withoutContributions)).toBeUndefined();
  });

  it("jamais publié : aucune lecture ; échec : jamais de rejet non observé", async () => {
    const read = vi.fn();
    expect(await startPreviewContributions({ slug: "brouillon", firstPublishedAt: null }, { publicReadReady: true, read }).settle(withContributions)).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
    const failing = vi.fn().mockRejectedValue(new Error("down"));
    const started = startPreviewContributions(published, { publicReadReady: true, read: failing });
    await Promise.resolve();
    expect(await started.settle(withContributions)).toEqual({ slug: "test-recette-a15", initial: null });
  });
});
