import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { contributionsSceneSnapshot, solveContributionsScene } from "@/lib/memorial/contributions/contributions-scene";
import { sceneOptions } from "./placement-engine";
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
 */
const RATIOS: Record<string, [number, number]> = { p: [3, 4], l: [4, 3], c: [1, 1], w: [16, 9], t: [9, 16], x: [239, 100] };

describe("13-B.14 — mêmes placements qu'avant l'optimisation", () => {
  it("la version correspond aux empreintes gardées", () => {
    expect(CONTRIBUTIONS_PLACEMENT_VERSION).toBe(1);
  });
  for (const [scene, digests] of Object.entries(reference)) {
    it(`${scene} : ${Object.keys(digests).length} suites, au caractère près`, () => {
      const [frame, theme] = scene.split("-") as ["desktop" | "mobile", "light" | "dark" | "epure"];
      const got = Object.fromEntries(
        Object.keys(digests).map((sequence) => {
          const items = sequence.split(",").map((k, i) => (k === "C" || k === "R" ? { id: `${i}`, kind: k === "C" ? ("condolence" as const) : ("story" as const) } : { id: `${i}`, kind: "photo" as const, photo: { width: RATIOS[k][0], height: RATIOS[k][1] } }));
          const r = solveContributionsScene(items, sceneOptions(frame, theme));
          return [sequence, createHash("sha256").update(contributionsSceneSnapshot(r)).digest("hex").slice(0, 16)];
        }),
      );
      expect(got).toEqual(digests);
    }, 60_000);
  }
});
