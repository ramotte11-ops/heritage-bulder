import { describe, expect, it } from "vitest";
import { COLLECTIONS } from "@/config/skins";
import { builderCollectionChoices } from "./collection-access";

/** 13-L2 — les collections proposées par le Builder (double cadrage, sélection). */
describe("builderCollectionChoices", () => {
  it("Épure reste fermée aux familles : outil simple pour tous (protection inchangée)", () => {
    expect(COLLECTIONS.epure.openToFamilies).toBe(false);
    expect(builderCollectionChoices("intemporel", { ownerId: "owner-a" })).toEqual(["intemporel"]);
    expect(builderCollectionChoices("intemporel", { ownerId: null })).toEqual(["intemporel"]);
  });

  it("un compte de recette autorisé voit les deux collections, dans l'ordre de l'offre", () => {
    expect(builderCollectionChoices("intemporel", { ownerId: "owner-a" }, ["owner-a"])).toEqual(["intemporel", "epure"]);
    expect(builderCollectionChoices("epure", { ownerId: "owner-a" }, ["owner-a"])).toEqual(["intemporel", "epure"]);
  });

  it("un visiteur anonyme n'est jamais un compte de recette", () => {
    expect(builderCollectionChoices("intemporel", { ownerId: null }, ["owner-a"])).toEqual(["intemporel"]);
  });

  it("skin culturel ou inconnu : outil simple", () => {
    for (const skin of ["musulman", "juif", "hindou", "x", null, undefined]) {
      expect(builderCollectionChoices(skin, { ownerId: "owner-a" }, ["owner-a"])).toEqual(["intemporel"]);
    }
  });
});
