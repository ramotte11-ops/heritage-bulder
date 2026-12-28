import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ARTISTIC_CATALOGUE, videoCompositionOf } from "@/config/artistic-catalogue";
import { buildFounderAtelierContent, resolveFounderAtelierMedia } from "@/lib/admin/founder-atelier-fixture";
import { commitA15 } from "@/lib/builder/guided-flow/contributions-step";
import { commitA16 } from "@/lib/builder/guided-flow/video-step";
import { assembleMemorial } from "@/lib/memorial/assembly/assemble-memorial";
import { adaptVideoHommageV1Section } from "@/lib/memorial/assembly/renderer-adapters";
import { createVideoDraftId, writeVideoItems } from "@/lib/memorial/video/video-content";
import { VIDEO_CANVASES, VIDEO_COMPOSITIONS, type VideoComposition } from "./index";

vi.mock("server-only", () => ({}));

const ALL: VideoComposition[] = Object.values(VIDEO_COMPOSITIONS);
const GROUNDS = ALL.flatMap((c) => (["mobile", "desktop"] as const).map((format) => ({ id: `${c.id} ${format}`, c, ground: c[format], format })));

const channel = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x! + 0.05) / (y! + 0.05);
};

describe("13-B.11 — vingt compositions vidéo", () => {
  it("cinq univers, deux collections, deux formats", () => {
    expect(GROUNDS).toHaveLength(20);
    expect(new Set(GROUNDS.map(({ ground }) => ground.avif)).size).toBe(20);
  });

  it.each(GROUNDS)("$id : ressources de l'univers, présentes, aux dimensions du format", ({ c, ground, format }) => {
    const [collection, universe] = c.id.split("-");
    expect(collection).toBe(c.collection);
    for (const [type, url] of [["avif", ground.avif], ["webp", ground.webp]] as const) {
      expect(url).toMatch(new RegExp(`^/assets/fingerprinted/[0-9a-f]{64}-${collection}-${universe}-video-${format}-fond\\.${type}$`));
      expect(existsSync(path.join(process.cwd(), "public", url)), url).toBe(true);
    }
    expect({ width: ground.width, height: ground.height }).toEqual(VIDEO_CANVASES[c.collection][format]);
    // Texte ≥ 4,5 sur le papier ; cadres et anneaux ≥ 3.
    expect(contrast(c.ink.text, ground.tone)).toBeGreaterThan(4.5);
    expect(contrast((format === "desktop" && c.ink.lineDesktop) || c.ink.line, ground.tone)).toBeGreaterThan(3);
  });

  it("13-B.12 — le filet africain Desktop, seul éclairci, garde 3:1 sur la zone la plus claire de son panneau", () => {
    expect(ALL.filter((c) => c.ink.lineDesktop).map((c) => c.id)).toEqual(["intemporel-africain"]);
    // 99e centile de luminance relevé sur le fond, sous les sélecteurs ; l'ancien filet y mesurait 2,54.
    const brightest = 0.1223;
    expect((luminance("#E6916A") + 0.05) / (brightest + 0.05)).toBeLessThan(3);
    expect((luminance(VIDEO_COMPOSITIONS["intemporel-africain"].ink.lineDesktop!) + 0.05) / (brightest + 0.05)).toBeGreaterThan(3);
  });

  it("aucune donnée vidéo, aucun texte ni marque dans les compositions", () => {
    for (const c of ALL) expect(Object.keys(c).sort()).toEqual(["collection", "desktop", "id", "ink", "mobile", "variant"]);
    expect(JSON.stringify(ALL)).not.toMatch(/hommage|heritage|duration|poster|title/i);
  });

  it("la scène de la feuille de style garde les proportions de chaque fond", () => {
    const sheet = readFileSync(path.join(process.cwd(), "components/memorial/video/VideoHommageV1.module.css"), "utf8");
    for (const formats of Object.values(VIDEO_CANVASES)) for (const { width, height } of Object.values(formats)) expect(sheet).toMatch(new RegExp(`--w: ${width};\\s+--h: ${height};`));
  });

  it("l'identité du HERO choisit la composition ; les universelles n'en ont aucune", () => {
    for (const identity of ARTISTIC_CATALOGUE) {
      const composition = videoCompositionOf(identity);
      if (identity.universe === "universel") expect(composition).toBeNull();
      else expect(composition?.id).toBe(`${identity.collection}-${identity.universe}`);
    }
  });
});

describe("13-B.11 — aperçu et page publique", () => {
  it("la même assemblée donne la même composition au brouillon et à la copie publiée", async () => {
    const a15 = commitA15(buildFounderAtelierContent(), { condolences: true, stories: true, photos: true });
    const a16 = a15.ok ? commitA16(a15.content, [{ id: createVideoDraftId(), title: "Au jardin", durationSeconds: 12 }]) : a15;
    if (!a16.ok) throw new Error("contenu de test refusé");
    const content = a16.content;
    for (const identity of ARTISTIC_CATALOGUE) {
      const universe = identity.universe === "universel" ? null : identity.universe;
      const shown = async (from: typeof content) => {
        const assembled = await assembleMemorial({ skin: identity.collection, skinVariant: "light", language: "fr", content: from, artisticUniverse: universe }, { resolveMedia: resolveFounderAtelierMedia });
        return assembled.status === "assembled" ? assembled.sections.find((section) => section.sectionId === "video")?.props : null;
      };
      const [draft, published] = [await shown(content), await shown(JSON.parse(JSON.stringify(content)))];
      expect(draft).toEqual(published);
      expect((draft as { composition?: VideoComposition } | undefined)?.composition?.id).toBe(universe === null ? undefined : `${identity.collection}-${universe}`);
    }
  });
});

describe("13-B.11 — adaptateur", () => {
  const content = writeVideoItems({} as never, [{ id: createVideoDraftId(), title: "Au jardin", durationSeconds: 12 }]);
  const run = (skin: "intemporel" | "epure", videoComposition?: VideoComposition | null) =>
    adaptVideoHommageV1Section({ content, skin, skinVariant: "light", language: "fr", resolveMedia: async () => null, videoComposition } as never);

  it("transmet la composition de la collection affichée, jamais une autre", async () => {
    expect(await run("epure", VIDEO_COMPOSITIONS["epure-juif"])).toMatchObject({ ok: true, props: { composition: { id: "epure-juif" } } });
    for (const result of [await run("intemporel", VIDEO_COMPOSITIONS["epure-juif"]), await run("epure", null), await run("intemporel")]) {
      expect(result.ok).toBe(true);
      expect(result.ok && "composition" in result.props).toBe(false);
    }
  });
});
