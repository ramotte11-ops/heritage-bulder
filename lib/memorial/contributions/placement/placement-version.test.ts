import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { contributionsSceneSnapshot, solveContributionsScene } from "@/lib/memorial/contributions/contributions-scene";
import { sceneOptions, sceneSteps } from "./placement-engine";
import { CONTRIBUTIONS_PLACEMENT_VERSION } from "./placement-scene";
import reference from "./placements-cc9ff48.json";

/**
 * 13-B.14 — l'identité des compositions, contre le moteur d'avant.
 *
 * `placements-cc9ff48.json` : empreintes calculées par le moteur du commit
 * cc9ff48 (13-B.13), AVANT toute optimisation — placements, ordre des essais et
 * motif de chaque échec compris. Le même fichier garde la version des
 * compositions conservées : si un placement change un jour volontairement,
 * CONTRIBUTIONS_PLACEMENT_VERSION augmente et les empreintes sont refaites.
 *
 * Version 2 (complément PO) : la composition de secours s'ajoute là où ce moteur
 * n'en trouve aucune. Les empreintes, elles, n'ont pas bougé : le moteur est
 * le même, et ce qu'il trouve est rendu tel quel.
 */
const RATIOS: Record<string, [number, number]> = { p: [3, 4], l: [4, 3], c: [1, 1], w: [16, 9], t: [9, 16], x: [239, 100] };
const itemsOf = (sequence: string) =>
  sequence.split(",").map((k, i) => (k === "C" || k === "R" ? { id: `${i}`, kind: k === "C" ? ("condolence" as const) : ("story" as const) } : { id: `${i}`, kind: "photo" as const, photo: { width: RATIOS[k][0], height: RATIOS[k][1] } }));
const composed = (...scene: Parameters<typeof sceneSteps>) => {
  const steps = sceneSteps(...scene);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
};

describe("13-B.14 — mêmes placements qu'avant l'optimisation", () => {
  it("la version correspond aux empreintes gardées", () => {
    expect(CONTRIBUTIONS_PLACEMENT_VERSION).toBe(2);
  });
  it("une composition trouvée par le moteur est rendue telle quelle, jamais retouchée par le secours", () => {
    let found = 0;
    for (const [scene, digests] of Object.entries(reference)) {
      const [frame, theme] = scene.split("-") as ["desktop" | "mobile", "light" | "dark" | "epure"];
      for (const sequence of Object.keys(digests).filter((_, i) => i % 4 === 0)) {
        const items = itemsOf(sequence);
        const direct = solveContributionsScene(items, sceneOptions(frame, theme));
        if (direct.status !== "PASS") continue;
        found++;
        expect(JSON.stringify(composed(frame, theme, items)), `${scene} ${sequence}`).toBe(JSON.stringify({ status: "PASS", placements: direct.placements }));
      }
    }
    expect(found).toBeGreaterThan(50);
  }, 60_000);
  for (const [scene, digests] of Object.entries(reference)) {
    it(`${scene} : ${Object.keys(digests).length} suites, au caractère près`, () => {
      const [frame, theme] = scene.split("-") as ["desktop" | "mobile", "light" | "dark" | "epure"];
      const got = Object.fromEntries(
        Object.keys(digests).map((sequence) => {
          const r = solveContributionsScene(itemsOf(sequence), sceneOptions(frame, theme));
          return [sequence, createHash("sha256").update(contributionsSceneSnapshot(r)).digest("hex").slice(0, 16)];
        }),
      );
      expect(got).toEqual(digests);
    }, 60_000);
  }
});
