import { describe, expect, it } from "vitest";
import { CONTRIBUTIONS_COMMON_FORMATS, CONTRIBUTIONS_MASTER_ITEMS, type ContributionsFormat, type ContributionsIntemporelTheme } from "@/config/contributions-master-measurements";
import type { Point } from "@/lib/memorial/gallery/dynamic-polaroid-qa";
import { cardLayout, cardPaperSize, cardShape, polaroidShape, type ContributionTextFormat } from "@/lib/memorial/contributions/contribution-shapes";
import { contributionAnchorSlot } from "@/lib/memorial/contributions/contributions-scene";

const FRAMES: ContributionsFormat[] = ["desktop", "mobile"];
const THEMES: ContributionsIntemporelTheme[] = ["light", "dark"];
const TEXT_FORMATS: ContributionTextFormat[] = ["condolence", "story-tall", "story-wide"];
const SOURCE = { condolence: "C1", "story-tall": "R1", "story-wide": "R2" } as const;

const edgeAngle = (p: Point[]) => (Math.atan2(p[1].y - p[0].y, p[1].x - p[0].x) * 180) / Math.PI;
/** Dans le polygone convexe, bord compris (tolérance numérique 1e-6). */
const insideOrOn = (q: Point, poly: Point[]) => {
  const s = poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length];
    return (b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x);
  });
  return s.every((v) => v >= -1e-6) || s.every((v) => v <= 1e-6);
};

describe("M4.2 Contributions — contrat géométrique Light / Dark", () => {
  it("les formats sont COMMUNS aux deux thèmes : référence Master Dark, arrondie au pixel", () => {
    for (const frame of FRAMES)
      for (const f of TEXT_FORMATS) {
        const ref = CONTRIBUTIONS_MASTER_ITEMS[frame].dark[SOURCE[f]].size;
        expect(cardPaperSize(f, frame)).toEqual({ width: Math.round(ref.width), height: Math.round(ref.height) });
      }
  });

  it("Desktop et Mobile gardent chacun leurs formats (responsive)", () => {
    for (const f of TEXT_FORMATS) expect(cardPaperSize(f, "desktop")).not.toEqual(cardPaperSize(f, "mobile"));
  });

  it("valeurs du contrat (px source)", () => {
    expect(CONTRIBUTIONS_COMMON_FORMATS.desktop).toEqual({
      condolence: { width: 437, height: 260 },
      "story-tall": { width: 396, height: 356 },
      "story-wide": { width: 423, height: 289 },
      polaroid: { width: 337, height: 386 },
    });
  });
});

describe("M4 Contributions — forme Carte", () => {
  it("a exactement trois formats textuels : la condoléance et deux récits (haut, large)", () => {
    expect(TEXT_FORMATS.map((f) => cardLayout(f, { width: 400, height: 300 }).format)).toEqual(["condolence", "story-tall", "story-wide"]);
  });

  for (const frame of FRAMES)
    for (const theme of THEMES) {
      it(`${frame} ${theme} : une carte posée dans ce thème a le format commun du repère`, () => {
        for (const f of TEXT_FORMATS) {
          const sh = cardShape(contributionAnchorSlot(frame, theme, SOURCE[f], f, CONTRIBUTIONS_MASTER_ITEMS[frame][theme][SOURCE[f]].center, 10, 0), f, frame);
          expect(sh.layout.kind === "card" && [sh.layout.card.paper.width, sh.layout.card.paper.height]).toEqual([CONTRIBUTIONS_COMMON_FORMATS[frame][f].width, CONTRIBUTIONS_COMMON_FORMATS[frame][f].height]);
        }
      });

      it(`${frame} ${theme} : une carte n'est jamais mise à l'échelle (dimensions identiques à toute échelle)`, () => {
        const v = contributionAnchorSlot(frame, theme, "C1", "condolence", CONTRIBUTIONS_MASTER_ITEMS[frame][theme].C1.center, 30, 0);
        const a = cardShape(v, "condolence", frame);
        const b = cardShape({ ...v, scaleBounds: { preferred: [0.5, 0.5], hard: [0.5, 2] } }, "condolence", frame);
        expect(a.outer0).toEqual(b.outer0);
        expect(a.s).toBe(1);
        expect(a.area).toBeCloseTo(cardPaperSize("condolence", frame).width * cardPaperSize("condolence", frame).height, 6);
      });

      it(`${frame} ${theme} : le papier suit l'inclinaison du Master et la zone de texte est dans le papier`, () => {
        for (const f of TEXT_FORMATS) {
          const slotId = SOURCE[f];
          const sh = cardShape(contributionAnchorSlot(frame, theme, slotId, f, CONTRIBUTIONS_MASTER_ITEMS[frame][theme][slotId].center, 10, 0), f, frame);
          expect(edgeAngle(sh.outer0)).toBeCloseTo(CONTRIBUTIONS_MASTER_ITEMS[frame][theme][slotId].rotationDeg, 6);
          for (const q of sh.photo0) expect(insideOrOn(q, sh.outer0)).toBe(true);
        }
      });
    }

  it("la zone protégée couvre le corps, la signature et l'en-tête fixe", () => {
    for (const f of TEXT_FORMATS) {
      const c = cardLayout(f, { width: 444, height: 264 });
      const p = c.protectedText;
      for (const r of [c.body, c.signature, ...(c.overline ? [c.overline] : [])]) {
        expect(r.x).toBeGreaterThanOrEqual(p.x - 1e-9);
        expect(r.y).toBeGreaterThanOrEqual(p.y - 1e-9);
        expect(r.x + r.width).toBeLessThanOrEqual(p.x + p.width + 1e-9);
        expect(r.y + r.height).toBeLessThanOrEqual(p.y + p.height + 1e-9);
      }
    }
  });
});

describe("M4 Contributions — forme Polaroid (A13 inchangé)", () => {
  const v = contributionAnchorSlot("desktop", "light", "P1", "polaroid", CONTRIBUTIONS_MASTER_ITEMS.desktop.light.P1.center, 40, 0);
  for (const [w, h] of [[3, 4], [4, 3], [1, 1], [9, 16], [16, 9], [239, 100]]) {
    it(`ratio ${w}:${h} : photographie entière, jamais recadrée ; légende protégée`, () => {
      const sh = polaroidShape(v, { width: w * 100, height: h * 100 }, 1);
      expect(sh.layout.kind).toBe("polaroid");
      if (sh.layout.kind !== "polaroid") return;
      const l = sh.layout.polaroid;
      expect(l.visibleFraction).toBe(1);
      expect(l.photo.width / l.photo.height).toBeCloseTo((w * 100) / (h * 100), 6);
      // Zone protégée : la bande de légende (légende et auteur), entre les marges latérales.
      for (const q of sh.photo0) expect(insideOrOn(q, sh.outer0)).toBe(true);
      const area = (p: Point[]) => Math.abs(p.reduce((s, a, i) => s + a.x * p[(i + 1) % p.length].y - p[(i + 1) % p.length].x * a.y, 0)) / 2;
      expect(area(sh.photo0)).toBeCloseTo(l.window.width * l.band.height, 4);
    });
  }
});
