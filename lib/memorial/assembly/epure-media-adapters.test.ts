import { describe, expect, it } from "vitest";
import type { MemorialContent } from "@/types/memorial";
import { RENDERER_ADAPTERS, type AdapterContext } from "./renderer-adapters";
import { fullAnnouncementWithTraditions, recordingResolver } from "./test-fixtures";

/**
 * 13-L5 — the media rubriques keep ONE engine for both collections: the
 * same renderer key and adapter serve Intemporel and Épure. In Épure the
 * props are the Intemporel props plus `collection: "epure"` (the dress);
 * an Intemporel section's props carry no `collection` key at all.
 */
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

function withVideos(): MemorialContent {
  return {
    ...fullAnnouncementWithTraditions(),
    video: { items: [{ id: "v-un", title: "Souvenirs", durationSeconds: 120 }, { id: "v-deux", title: null, durationSeconds: 60 }] },
  } as unknown as MemorialContent;
}

function withContributions(): MemorialContent {
  return { ...fullAnnouncementWithTraditions(), contributions: { features: { condolences: true, stories: true, photos: true } } } as unknown as MemorialContent;
}

const SHARED = [
  { key: "VideoHommageV1Section", content: withVideos },
  { key: "SymbolicOfferingsV1Section", content: fullAnnouncementWithTraditions },
  { key: "ContributionsV1Section", content: withContributions },
] as const;

describe("13-L5 — one engine, two dresses (media rubriques)", () => {
  for (const { key, content } of SHARED) {
    it(`${key}: Épure = Intemporel props + collection "epure"; Intemporel unchanged`, async () => {
      const epure = await RENDERER_ADAPTERS[key](context(content()));
      const intemporel = await RENDERER_ADAPTERS[key](context(content(), { skin: "intemporel" }));
      expect(epure.ok && intemporel.ok).toBe(true);
      if (!epure.ok || !intemporel.ok) return;
      expect("collection" in intemporel.props).toBe(false);
      expect(epure.props).toEqual({ ...intemporel.props, collection: "epure" });
      expect(await RENDERER_ADAPTERS[key](context(content(), { skin: null }))).toEqual({ ok: false, reason: "skinMismatch" });
    });
  }
});
