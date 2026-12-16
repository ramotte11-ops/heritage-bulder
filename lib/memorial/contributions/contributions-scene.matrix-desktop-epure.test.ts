import { describe, it } from "vitest";
import { checkMatrix } from "@/lib/memorial/contributions/contributions-scene-matrix";

describe("13-L5 Contributions Épure — matrice des 120 compositions, desktop (même moteur)", () => {
  it("chaque composition est résolue avec ses invariants, ou STOP explicite attendu", () => {
    checkMatrix("desktop", "epure");
  }, 600_000);
});
