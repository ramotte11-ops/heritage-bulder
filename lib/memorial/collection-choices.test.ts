import { describe, expect, it } from "vitest";
import { COLLECTIONS } from "@/config/skins";
import { builderCollectionChoices } from "./collection-access";

/** 13-L2 — les collections proposées par le Builder (double cadrage, sélection). */
describe("builderCollectionChoices", () => {
  it("Épure ouverte à toutes les familles (décision PO 2026-12-15) : les deux collections pour tous", () => {
    expect(COLLECTIONS.epure.openToFamilies).toBe(true);
    expect(builderCollectionChoices("intemporel", { ownerId: "owner-a" })).toEqual(["intemporel", "epure"]);
    expect(builderCollectionChoices("intemporel", { ownerId: null })).toEqual(["intemporel", "epure"]);
    expect(builderCollectionChoices("epure", { ownerId: null })).toEqual(["intemporel", "epure"]);
  });

  it("un compte de recette autorisé voit les deux collections, dans l'ordre de l'offre", () => {
    expect(builderCollectionChoices("intemporel", { ownerId: "owner-a" }, ["owner-a"])).toEqual(["intemporel", "epure"]);
    expect(builderCollectionChoices("epure", { ownerId: "owner-a" }, ["owner-a"])).toEqual(["intemporel", "epure"]);
  });

  it("un visiteur anonyme (builder invité) voit aussi les deux collections", () => {
    expect(builderCollectionChoices("intemporel", { ownerId: null }, ["owner-a"])).toEqual(["intemporel", "epure"]);
  });

  it("skin culturel ou inconnu : outil simple", () => {
    for (const skin of ["musulman", "juif", "hindou", "x", null, undefined]) {
      expect(builderCollectionChoices(skin, { ownerId: "owner-a" }, ["owner-a"])).toEqual(["intemporel"]);
    }
  });
});
