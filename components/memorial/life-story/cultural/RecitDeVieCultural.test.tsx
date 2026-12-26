// @vitest-environment jsdom
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { MemorialContent } from "@/types/memorial";
import { ARTISTIC_CATALOGUE, artisticIdentity, lifeStoryCompositionOf } from "@/config/artistic-catalogue";
import { LIFE_STORY_COMPOSITIONS, lifeStoryCulturalVars, type LifeStoryComposition } from "@/config/life-story-compositions";

/** 13-B.06 — the cultural Récits de vie: state and wiring contracts. Pixels
 * are qualified in the browser. */
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "font-mock", className: "" });
  return { Allura: font, Playfair_Display: font, Inter: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font };
});

const { RecitDeVieEpure } = await import("../epure/RecitDeVieEpure");
const { RecitDeVieV2 } = await import("../v2/RecitDeVieV2");

// jsdom n'ouvre pas les fenêtres modales natives.
const dialogProto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal?: () => void };
dialogProto.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};

afterEach(cleanup);

const CULTURAL = ARTISTIC_CATALOGUE.filter((entry) => entry.universe !== "universel");
type Id = keyof typeof LIFE_STORY_COMPOSITIONS;
const IDS = Object.keys(LIFE_STORY_COMPOSITIONS) as Id[];
const LONG = `Elle ouvrait la porte.\n\n${"À l’aube, « cœur » léger, elle chantait. ".repeat(60)}Fin.`;
const CONTENT = { hero: { displayName: "Ahmed" }, personWords: { text: LONG }, lovedThings: { text: "Le café du matin." }, legacy: { text: null } } as unknown as MemorialContent;

function story(id: Id, content = CONTENT, language: "fr" | "en" | "es" = "fr") {
  const composition: LifeStoryComposition = LIFE_STORY_COMPOSITIONS[id];
  const props = { content, language, composition };
  return composition.collection === "epure" ? <RecitDeVieEpure {...props} skinVariant="light" /> : <RecitDeVieV2 {...props} skinVariant="dark" />;
}
const resources = ({ paper, sprites }: LifeStoryComposition) =>
  (["mobile", "desktop"] as const).flatMap((format) => [...Object.values(paper[format].master), ...Object.values(paper[format].band), sprites[format]])
    .filter((value): value is string => typeof value === "string" && value.startsWith("/"));

describe("registry", () => {
  it("one composition per cultural identity, in the ambiance of its mockup, with its own files", () => {
    expect(IDS).toHaveLength(10);
    for (const entry of CULTURAL) {
      const composition: LifeStoryComposition = LIFE_STORY_COMPOSITIONS[entry.id as Id];
      expect(composition.id).toBe(entry.id);
      expect(composition.collection).toBe(entry.collection);
      expect(composition.variant).toBe(entry.collection === "epure" ? "dark" : "light");
      expect(new Set(resources(composition)).size).toBe(10);
      for (const src of resources(composition)) {
        expect(src).toContain(`-${entry.collection}-${entry.universe}-recit-`);
        expect(existsSync(join(process.cwd(), "public", src)), src).toBe(true);
      }
    }
    for (const collection of ["intemporel", "epure"] as const)
      for (const [key, value] of Object.entries(lifeStoryCulturalVars(collection))) expect(Number.isFinite(value), key).toBe(true);
  });

  it("served to its own identity, never to a universal tribute", () => {
    for (const entry of ARTISTIC_CATALOGUE) {
      const composition: LifeStoryComposition | undefined = LIFE_STORY_COMPOSITIONS[entry.id as Id];
      expect(lifeStoryCompositionOf(artisticIdentity(entry.id))).toBe(composition ?? null);
    }
  });
});

describe("the common content and reading sheet", () => {
  it.each(IDS)("%s: three chapters, one excerpt, the whole text on its own paper", (id) => {
    const { getByTestId } = render(story(id));
    const section = getByTestId("recit-de-vie-cultural");
    expect(section.dataset.composition).toBe(id);
    expect([...section.querySelectorAll("[data-matter]")].map((node) => (node as HTMLElement).dataset.matter)).toEqual(["a10", "a11", "a12"]);
    expect(section.textContent).toContain("d’Ahmed");
    expect(section.textContent).toContain("Le café du matin.");
    expect(section.textContent).not.toMatch(/Marie|Isaac|Priya|Amadou/);
    for (const ornament of section.querySelectorAll("[data-ornament]")) expect(ornament.getAttribute("aria-hidden")).toBe("true");
    expect(section.querySelector("[data-life-story-excerpt] p")!.textContent!.length).toBeLessThanOrEqual(240);

    fireEvent.click(screen.getByRole("button", { name: /Lire la suite — Son histoire/ }));
    const sheet = screen.getByRole("dialog", { name: "Son histoire, sa personnalité" });
    expect(sheet.dataset.dress).toBe(id);
    expect(sheet.querySelector("p")!.textContent!.replaceAll("\u00a0", " ")).toBe(LONG);
    const own = resources(LIFE_STORY_COMPOSITIONS[id]);
    const used = [...sheet.getAttribute("style")!.matchAll(/url\("?([^")]+)"?\)/g)].map((match) => match[1]);
    expect(used.length).toBeGreaterThan(0);
    for (const src of used) expect(own).toContain(src);
  });
});
