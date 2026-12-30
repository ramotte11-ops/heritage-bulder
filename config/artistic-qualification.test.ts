import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { localUniversesAlias } from "../next.config";
import nextConfig from "../next.config";
import { ARTISTIC_CATALOGUE, UNIVERSE_IDS, artisticIdentity, artisticIdentityOf, heroCompositionOf, isOpenToFamilies, storedArtisticIdentity } from "./artistic-catalogue";
import { LOCAL_QUALIFICATION } from "./artistic-qualification";
import { TRANSLATION_KEYS } from "@/lib/i18n/keys";
import { DICTIONARIES } from "@/lib/i18n/translate";

const ROOT = path.resolve(import.meta.dirname, "..");

function sources(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = `${dir}/${entry.name}`;
    return entry.isDirectory() ? sources(file) : /\.tsx?$/.test(entry.name) && !entry.name.includes(".test.") ? [file] : [];
  });
}

describe("UX-H — the local qualification never reaches a build", () => {
  it("only `next dev`, asked explicitly, reads the local module", () => {
    expect(localUniversesAlias("development", "1")).toEqual({
      "@/config/artistic-qualification": "./config/artistic-qualification.local.ts",
    });
    for (const env of ["production", "test", undefined]) expect(localUniversesAlias(env, "1")).toEqual({});
    for (const asked of [undefined, "", "0", "true"]) expect(localUniversesAlias("development", asked)).toEqual({});
    expect(nextConfig.turbopack?.resolveAlias).toEqual({});
  });

  it("no source of the product imports the local module", () => {
    const importing = ["app", "components", "config", "lib"].flatMap(sources).filter((file) =>
      /from\s+["'][^"']*artistic-qualification\.local["']|import\(["'][^"']*artistic-qualification\.local["']\)/.test(readFileSync(path.join(ROOT, file), "utf8")));
    expect(importing).toEqual([]);
  });

  it("without it, an identity still at the pilot stage, or whose inscription is not accepted, stays closed", () => {
    expect(LOCAL_QUALIFICATION).toBe(false);
    for (const identity of ARTISTIC_CATALOGUE) {
      expect(isOpenToFamilies({ ...identity, stage: "pilot" }), identity.id).toBe(false);
      const accepted = heroCompositionOf(identity)?.inscription?.validated ?? true;
      expect(isOpenToFamilies({ ...identity, stage: "qualified" }), identity.id).toBe(accepted);
    }
  });

  it("with it, the six universes open in the reference order, two creations each, one ambiance for a cultural one", async () => {
    vi.resetModules();
    vi.doMock("@/config/artistic-qualification", () => import("./artistic-qualification.local"));
    const local = await import("./artistic-catalogue");
    const open = local.ARTISTIC_CATALOGUE.filter(local.isOpenToFamilies);
    expect(open).toHaveLength(12);
    expect([...new Set(open.map(({ universe }) => universe))].sort()).toEqual([...UNIVERSE_IDS].sort());
    expect(new Set(open.map(({ thumbnail }) => thumbnail!.avif)).size).toBe(12); // no stand-in
    for (const { universe, ambiances } of open) {
      if (universe !== "universel") expect(ambiances).toHaveLength(1);
    }
    vi.doUnmock("@/config/artistic-qualification");
    vi.resetModules();
  });

  it("follows the PO's order and names every universe for the families", () => {
    expect(UNIVERSE_IDS).toEqual(["universel", "chretien", "musulman", "juif", "indien", "africain"]);
    for (const id of UNIVERSE_IDS) expect(TRANSLATION_KEYS).toContain(`style.universe.${id}`);
  });

  it("13-B.15 — « Essence » is a commercial name only: same in three languages, identifiers unchanged", () => {
    for (const dictionary of Object.values(DICTIONARIES)) {
      expect(dictionary["style.universe.universel"]).toBe("Essence");
      expect(Object.values(dictionary).filter((text) => /\b(universel(le)?s?|universal(es)?)\b/i.test(String(text)))).toEqual([]);
    }
    for (const skin of ["intemporel", "epure"] as const) {
      expect(storedArtisticIdentity(artisticIdentity(`${skin}-universel`))).toEqual({ skin, artisticUniverse: null });
      expect(artisticIdentityOf(skin, null)?.id).toBe(`${skin}-universel`);
    }
  });
});
