import { describe, expect, it } from "vitest";
import type { MemorialContent } from "@/types/memorial";
import { RENDERER_ADAPTERS, type AdapterContext } from "./renderer-adapters";
import { assembleMemorial } from "./assemble-memorial";
import { fullAnnouncementWithTraditions, recordingResolver, throughA03 } from "./test-fixtures";

/**
 * 13-L4 — the Épure editorial renderers read exactly what their Intemporel
 * V2 twins read (same adapter, same refusals); only the drawing differs.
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

const PAIRS = [
  { section: "deathNotice", epure: "DeathNoticeEpure", intemporel: "DeathNoticeV2" },
  { section: "ceremony", epure: "CeremonyEpure", intemporel: "CeremonyV2" },
  { section: "story", epure: "RecitDeVieEpure", intemporel: "RecitDeVieV2" },
  { section: "traditions", epure: "TraditionsEpure", intemporel: "TraditionsV2" },
] as const;

describe("13-L4 — Épure editorial adapters", () => {
  for (const pair of PAIRS) {
    it(`${pair.epure}: same props as ${pair.intemporel}, Épure only`, async () => {
      const content = fullAnnouncementWithTraditions();
      const epure = await RENDERER_ADAPTERS[pair.epure](context(content));
      const intemporel = await RENDERER_ADAPTERS[pair.intemporel](context(content, { skin: "intemporel" }));
      expect(epure.ok).toBe(true);
      expect(intemporel.ok).toBe(true);
      if (!epure.ok || !intemporel.ok) return;
      expect(epure.props).toEqual(intemporel.props);

      expect(await RENDERER_ADAPTERS[pair.epure](context(content, { skin: "intemporel" }))).toEqual({
        ok: false,
        reason: "skinMismatch",
      });
      expect(await RENDERER_ADAPTERS[pair.intemporel](context(content))).toEqual({ ok: false, reason: "skinMismatch" });
    });
  }

  it("DeathNoticeEpure refuses an unreadable notice (contentUnreadable)", async () => {
    const content = { ...throughA03(), deathNotice: "corrupted" } as unknown as MemorialContent;
    expect(await RENDERER_ADAPTERS.DeathNoticeEpure(context(content))).toEqual({ ok: false, reason: "contentUnreadable" });
  });

  it("an Épure memorial assembles its Avis with the Épure renderer", async () => {
    const assembled = await assembleMemorial(
      { skin: "epure", skinVariant: "light", language: "fr", content: throughA03() },
      { resolveMedia: recordingResolver().resolve },
    );
    const section = assembled.sections.find((s) => s.sectionId === "deathNotice");
    expect(section?.rendererKey).toBe("DeathNoticeEpure");
    expect(assembled.failures).toEqual([]);
  });
});
