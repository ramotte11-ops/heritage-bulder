import { describe, expect, it } from "vitest";
import type { MemorialContent } from "@/types/memorial";
import { RENDERER_ADAPTERS, adaptHeroEpure, type AdapterContext } from "./renderer-adapters";
import type { ResolvedMedia } from "./media-resolver";
import { FIXTURE_HERO_MEDIA_ID, FIXTURE_READ_URL, fullAnnouncement, recordingResolver } from "./test-fixtures";

/** 13-L2 — adaptateur du Hero Épure : mêmes lectures et refus que l'Intemporel. */
function context(content: MemorialContent, overrides: Partial<AdapterContext> = {}): AdapterContext {
  return {
    skin: "epure",
    skinVariant: "light",
    language: "fr",
    content,
    resolveMedia: recordingResolver().resolve,
    ...overrides,
  } as AdapterContext;
}

describe("adaptHeroEpure", () => {
  it("est enregistré dans la table des adaptateurs", () => {
    expect(RENDERER_ADAPTERS.HeroEpure).toBe(adaptHeroEpure);
  });

  it("ne transmet que l'URL résolue, le Hero complet et la langue — aucune variante", async () => {
    const resolver = recordingResolver(
      (request) => ({ mediaId: request.mediaId, readUrl: FIXTURE_READ_URL, storagePath: "leak/original.jpg" }) as ResolvedMedia,
    );
    const result = await adaptHeroEpure(context(fullAnnouncement(), { resolveMedia: resolver.resolve }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.props.photo).toEqual({ readUrl: FIXTURE_READ_URL });
    expect(Object.keys(result.props).sort()).toEqual(["hero", "language", "photo"]);
    expect(resolver.calls).toEqual([{ mediaId: FIXTURE_HERO_MEDIA_ID, purpose: "hero" }]);
  });

  it("refuse Intemporel et un skin culturel (skinMismatch)", async () => {
    for (const skin of ["intemporel", "musulman"] as const) {
      expect(await adaptHeroEpure(context(fullAnnouncement(), { skin }))).toEqual({ ok: false, reason: "skinMismatch" });
    }
  });

  it("refuse une photo non résolue", async () => {
    const resolver = recordingResolver(() => null);
    expect(await adaptHeroEpure(context(fullAnnouncement(), { resolveMedia: resolver.resolve }))).toEqual({ ok: false, reason: "mediaUnavailable" });
  });
});
