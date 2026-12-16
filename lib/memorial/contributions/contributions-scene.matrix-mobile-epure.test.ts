import { describe, it } from "vitest";
import { checkMatrix } from "@/lib/memorial/contributions/contributions-scene-matrix";

describe("13-L5 Contributions Épure — matrice des 120 compositions, mobile (même moteur)", () => {
  it("chaque composition est résolue avec ses invariants, ou STOP explicite attendu", () => {
    checkMatrix("mobile", "epure");
  }, 600_000);
});
