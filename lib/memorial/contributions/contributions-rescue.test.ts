import { describe, expect, it } from "vitest";
import type { ContributionsFormat, ContributionsTheme } from "@/config/contributions-master-measurements";
import { CONTRIBUTIONS_RESCUE_SCALES, contributionsRescue } from "./contributions-rescue";
import { solveContributionsScene, type ContributionSceneItem, type ContributionScenePlacement } from "./contributions-scene";
import { expectSceneInvariants } from "./contributions-scene-matrix";
import { sceneOptions, sceneSteps } from "./placement/placement-engine";
import { bindScene, readStoredScene } from "./placement/placement-scene";

/** 13-B.14, complément PO — la composition de secours : là où le moteur renonce, et là seulement. */
type Scene = [ContributionsFormat, ContributionsTheme];
const SCENES: Scene[] = (["desktop", "mobile"] as const).flatMap((f) => (["light", "dark", "epure"] as const).map((t): Scene => [f, t]));
const list = (...shapes: ("C" | "R" | number)[]): ContributionSceneItem[] =>
  shapes.map((s, i) => (typeof s === "number" ? { id: `${i}`, kind: "photo", photo: { width: Math.round(s * 4000), height: 4000 } } : { id: `${i}`, kind: s === "C" ? "condolence" : "story" }));
const composed = ([frame, theme]: Scene, items: ContributionSceneItem[], rescue = false) => {
  const steps = sceneSteps(frame, theme, items, rescue);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
};
const check = ([frame, theme]: Scene, placements: ContributionScenePlacement[], shown: ContributionSceneItem[]) => {
  expectSceneInvariants({ frame, theme, placements }, shown, { geometry: sceneOptions(frame, theme).geometry, minScale: CONTRIBUTIONS_RESCUE_SCALES.at(-1) });
  for (const p of placements) {
    if (p.layout.kind !== "polaroid") continue;
    const { photo, window } = p.layout.polaroid;
    const source = shown[Number(p.itemId)].photo!;
    // Entière et à son rapport naturel, dans sa fenêtre : ni rognée, ni déformée.
    expect(photo.width / photo.height / (source.width / source.height)).toBeCloseTo(1, 2);
    expect(photo.width).toBeLessThanOrEqual(window.width + 0.01);
    expect(photo.height).toBeLessThanOrEqual(window.height + 0.01);
  }
};

const T = 9 / 16;
/** Sans composition possible jusqu'à 13-B.14 (recensement de 4 278 scènes). */
const IMPOSSIBLE: [Scene, ContributionSceneItem[]][] = [
  ...(["light", "dark"] as const).flatMap((theme): [Scene, ContributionSceneItem[]][] => [
    [["desktop", theme], list(T, T, T, T)],
    [["desktop", theme], list(3 / 4, T, 16 / 9)],
    [["desktop", theme], list("C", 4 / 3, 1170 / 2532, 3 / 2)],
    [["desktop", theme], list(1, 1170 / 2532, "R", 3 / 4)],
    [["desktop", theme], list(1 / 3, 1 / 3, 3 / 2, 1 / 3)],
    [["mobile", theme], list(T, T, 16 / 9, 16 / 9)],
    [["mobile", theme], list(3 / 4, 3 / 4, 16 / 9, 16 / 9)],
  ]),
  [["mobile", "epure"], list(T, T, 4 / 3, 4 / 3)],
];

describe("13-B.14, complément PO — les impossibilités connues", () => {
  it.each(IMPOSSIBLE.map(([scene, items]) => [`${scene.join(" ")} ${items.map((i) => (i.photo ? (i.photo.width / i.photo.height).toFixed(2) : i.kind)).join(" · ")}`, scene, items] as const))("%s : toutes les contributions sont posées", (_, scene, items) => {
    expect(solveContributionsScene(items, sceneOptions(...scene)).status).toBe("CONTRIBUTIONS_NO_HARMONIOUS_PLACEMENT");
    const stored = composed(scene, items);
    expect(stored.status).toBe("PASS");
    expect(stored.placements).toHaveLength(items.length);
    check(scene, stored.placements, items);
    // Toutes les photographies à la même réduction.
    expect(new Set(stored.placements.filter((p) => p.kind === "photo").map((p) => p.scale)).size).toBe(1);
    // Déterministe, et gardée puis relue comme toute composition.
    expect(JSON.stringify(composed(scene, items))).toBe(JSON.stringify(stored));
    expect(JSON.stringify(readStoredScene(JSON.parse(JSON.stringify(stored)), items))).toBe(JSON.stringify(stored));
  }, 30_000);
});

describe("13-B.14, complément PO — jamais une rubrique vide", () => {
  it.each(SCENES.map((s) => [s.join(" "), s] as const))("%s : le secours seul pose toujours, quels que soient les rapports", (_, scene) => {
    const ratios = [0.2, 0.33, 0.46, 0.5625, 0.6, 0.67, 0.75, 0.9, 1, 1.2, 1.33, 1.5, 1.78, 2.39, 3, 5];
    ratios.forEach((r, i) => {
      const other = ratios[(i * 5 + 3) % ratios.length];
      for (const items of [list(r), list("C", r), list(r, other, "R"), list(r, r, r, r), list(other, r, "C", r), list("R", "C", r, other)]) {
        const { status, placements } = composed(scene, items, true);
        expect(status).toBe("PASS");
        check(scene, placements, items.slice(0, placements.length));
      }
    });
    for (const texts of ["C", "R", "CC", "RR", "CCC", "RRR", "CCCC", "RRRR", "CRCR"]) {
      const items = list(...([...texts] as ("C" | "R")[]));
      const { placements } = composed(scene, items, true);
      expect(placements.length).toBeGreaterThan(0);
      check(scene, placements, items.slice(0, placements.length));
    }
  }, 60_000);

  it("en dernier recours, une contribution de moins : la dernière, et l'ordre est gardé", () => {
    // Trois condoléances sur la grille des Masters Mobile (hors production) : aucune réduction n'y peut rien.
    const items = list("C", "C", "C");
    const placements = contributionsRescue(items, { frame: "mobile", theme: "light" });
    expect(placements.map((p) => p.itemId).sort()).toEqual(["0", "1"]);
    expectSceneInvariants({ frame: "mobile", theme: "light", placements }, items.slice(0, 2));
    const stored = { status: "PASS" as const, placements };
    expect(readStoredScene(stored, items)).toEqual(stored);
    expect(bindScene(stored, items.map((it, i) => ({ ...it, id: `personne-${i}` }))).map((p) => p.itemId).sort()).toEqual(["personne-0", "personne-1"]);
    // Une composition qui sauterait une contribution n'est pas un secours : refusée.
    expect(readStoredScene({ status: "PASS", placements: placements.map((p) => ({ ...p, itemId: p.itemId === "1" ? "2" : p.itemId })) }, items)).toBeNull();
  });

  it("rien à poser : rien", () => {
    expect(contributionsRescue([], sceneOptions("desktop", "light"))).toEqual([]);
  });
});
