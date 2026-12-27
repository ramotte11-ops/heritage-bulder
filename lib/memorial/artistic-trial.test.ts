import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { COLLECTION_IDS } from "@/config/skins";
import { builderCollectionChoices } from "./collection-access";
import { availableUniverses, offeredArtisticIdentities, reviewableArtisticIdentities, universalIdentities } from "./artistic-choices";
import {
  cancelArtisticTrial,
  resolveArtisticConfirmation,
  shownVariant,
  startArtisticTrial,
  tryArtisticAmbiance,
  tryArtisticIdentity,
} from "./artistic-trial";

// The refusals are proven on closed universes, whichever ones the PO has opened
// since (`config/artistic-catalogue.test.ts` holds that decision).
vi.mock("@/config/artistic-catalogue", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/config/artistic-catalogue")>();
  return {
    ...real,
    isOpenToFamilies: (identity: import("@/config/artistic-catalogue").ArtisticIdentity) =>
      identity.universe === "universel" && real.isOpenToFamilies(identity),
  };
});

const ACTOR = {} as Parameters<typeof builderCollectionChoices>[1];

describe("13-B.01 — discovery", () => {
  it("offers a family exactly the collections the existing rights allow, universal only", () => {
    for (const skin of [null, "intemporel", "epure"]) {
      const offered = offeredArtisticIdentities(skin, ACTOR);
      expect(offered.map((entry) => entry.collection)).toEqual(COLLECTION_IDS.filter((id) => builderCollectionChoices(skin, ACTOR).includes(id)));
      expect(offered.every((entry) => entry.stage === "qualified" && entry.universe === "universel")).toBe(true);
      expect(availableUniverses(offered)).toEqual(offered.length > 0 ? ["universel"] : []);
    }
  });

  it("offers nothing to a memorial of a historical cultural offer", () => {
    for (const skin of ["musulman", "juif", "hindou"]) expect(offeredArtisticIdentities(skin, ACTOR)).toEqual([]);
  });

  it("lists the pilots for review only", () => {
    const all = reviewableArtisticIdentities();
    expect(availableUniverses(all, "epure")).toEqual(["universel", "chretien", "musulman", "juif", "indien", "africain"]);
    expect(universalIdentities(all).map((entry) => entry.id)).toEqual(["intemporel-universel", "epure-universel"]);
  });
});

describe("13-B.01 — trial", () => {
  const stored = { skin: "intemporel", skinVariant: "light" } as const;
  const start = () => startArtisticTrial(stored)!;

  it("tries freely, then cancels back to exactly what is stored", () => {
    let trial = start();
    for (const id of ["epure-universel", "intemporel-musulman", "epure-musulman", "epure-juif"] as const) {
      trial = tryArtisticIdentity(trial, id);
      expect(trial.stored).toEqual({ ...stored, artisticUniverse: null });
    }
    expect(trial.shownIdentity).toBe("epure-juif");
    expect(cancelArtisticTrial(trial)).toEqual(start());
  });

  it("keeps the wished ambiance while visiting an identity with a single one", () => {
    let trial = tryArtisticAmbiance(start(), "dark");
    trial = tryArtisticIdentity(trial, "epure-universel");
    expect(shownVariant(trial)).toBe("light");
    expect(tryArtisticAmbiance(trial, "light").wishedVariant).toBe("light");
    expect(shownVariant(tryArtisticIdentity(trial, "intemporel-universel"))).toBe("dark");
  });

  it("answers a confirmation with the values to store, together", () => {
    expect(resolveArtisticConfirmation(start())).toEqual({ status: "unchanged" });
    expect(resolveArtisticConfirmation(tryArtisticAmbiance(start(), "dark"))).toEqual({ status: "confirmable", skin: "intemporel", artisticUniverse: null, skinVariant: "dark" });
    expect(resolveArtisticConfirmation(tryArtisticIdentity(start(), "epure-universel"))).toEqual({ status: "confirmable", skin: "epure", artisticUniverse: null, skinVariant: "light" });
    expect(resolveArtisticConfirmation(tryArtisticIdentity(start(), "epure-musulman"))).toEqual({ status: "unavailable" });
  });

  it("never overwrites the stored Intemporel ambiance when confirming Épure", () => {
    const trial = startArtisticTrial({ skin: "intemporel", skinVariant: "dark" })!;
    expect(resolveArtisticConfirmation(tryArtisticIdentity(trial, "epure-universel"))).toMatchObject({ skinVariant: "dark" });
  });

  it("resumes on a stored cultural identity, cancels back to it, and can leave it for a universal one", () => {
    const saved = startArtisticTrial({ skin: "epure", artisticUniverse: "musulman", skinVariant: "dark" })!;
    expect(saved.shownIdentity).toBe("epure-musulman");
    expect(shownVariant(saved)).toBe("light");
    expect(resolveArtisticConfirmation(saved)).toEqual({ status: "unchanged" });
    const away = tryArtisticIdentity(saved, "epure-universel");
    expect(cancelArtisticTrial(away)).toEqual(saved);
    expect(resolveArtisticConfirmation(away)).toEqual({ status: "confirmable", skin: "epure", artisticUniverse: null, skinVariant: "dark" });
    expect(startArtisticTrial({ skin: "epure", artisticUniverse: "inconnu" as never, skinVariant: "light" })).toBeNull();
  });

  it("does not start on a historical cultural memorial", () => {
    expect(startArtisticTrial({ skin: "musulman", skinVariant: "light" })).toBeNull();
  });

  it("cannot write: neither the trial nor the Hero imports an action, a store or a network call", () => {
    for (const path of ["lib/memorial/artistic-trial.ts", "components/memorial/hero/ArtisticHero.tsx"]) {
      const source = readFileSync(join(process.cwd(), path), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "");
      expect(source, path).not.toMatch(/fetch\(|localStorage|sessionStorage|indexedDB|supabase|[aA]ctions?"|"use server"|guest-draft/);
    }
  });
});
