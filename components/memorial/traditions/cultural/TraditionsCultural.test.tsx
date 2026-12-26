// @vitest-environment jsdom
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { TraditionsContent } from "@/types/traditions";
import { ARTISTIC_CATALOGUE, artisticIdentity, traditionsCompositionOf } from "@/config/artistic-catalogue";
import { TRADITIONS_COMPOSITIONS, traditionsCulturalVars, type TraditionsComposition } from "@/config/traditions-compositions";

/** 13-B.07 — the cultural Traditions & repères: state and wiring contracts.
 * Pixels are qualified in the browser. */
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "font-mock", className: "" });
  return { Allura: font, Playfair_Display: font, Inter: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font };
});

const { TraditionsEpure } = await import("../epure/TraditionsEpure");
const { TraditionsV2 } = await import("../v2/TraditionsV2");

// jsdom n'ouvre pas les fenêtres modales natives.
const dialogProto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal?: () => void };
dialogProto.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};

afterEach(cleanup);

const CULTURAL = ARTISTIC_CATALOGUE.filter((entry) => entry.universe !== "universel");
type Id = keyof typeof TRADITIONS_COMPOSITIONS;
const IDS = Object.keys(TRADITIONS_COMPOSITIONS) as Id[];
const LONG = `Après la cérémonie,\nnous nous retrouverons.\n\n${"À l’aube, « cœur » léger, chacun apportera un plat. ".repeat(80)}Fin.`;
const entries = (...own: [title: string | null, text: string][]): TraditionsContent => ({
  entries: own.map(([title, text], index) => ({ id: `r${index}`, origin: "custom", suggestionId: null, title, text })),
});

function rubrique(id: Id, traditions: TraditionsContent) {
  const composition: TraditionsComposition = TRADITIONS_COMPOSITIONS[id];
  const props = { traditions, language: "fr" as const, headingLevel: "section" as const, composition };
  return composition.collection === "epure" ? <TraditionsEpure {...props} skinVariant="light" /> : <TraditionsV2 {...props} skinVariant="dark" />;
}
const resources = (composition: TraditionsComposition) =>
  (["mobile", "desktop"] as const).flatMap((format) => [
    ...Object.values(composition.paper[format].master),
    ...Object.values(composition.paper[format].band),
    composition.sprites[format],
    ...(composition.collection === "intemporel" ? [composition.cards[format]] : []),
  ]).filter((value): value is string => typeof value === "string" && value.startsWith("/"));

describe("registry", () => {
  it("one composition per cultural identity, in the ambiance of its mockup, with its own files", () => {
    expect(IDS).toHaveLength(10);
    for (const entry of CULTURAL) {
      const composition: TraditionsComposition = TRADITIONS_COMPOSITIONS[entry.id as Id];
      expect(composition.id).toBe(entry.id);
      expect(composition.collection).toBe(entry.collection);
      expect(composition.variant).toBe(entry.collection === "epure" ? "light" : "dark");
      expect(new Set(resources(composition)).size).toBe(entry.collection === "epure" ? 10 : 12);
      for (const src of resources(composition)) {
        expect(src).toContain(`-${entry.collection}-${entry.universe}-traditions-`);
        expect(existsSync(join(process.cwd(), "public", src)), src).toBe(true);
      }
    }
    for (const collection of ["intemporel", "epure"] as const)
      for (const [key, value] of Object.entries(traditionsCulturalVars(collection))) expect(Number.isFinite(value), key).toBe(true);
  });

  it("served to its own identity, never to a universal tribute", () => {
    for (const entry of ARTISTIC_CATALOGUE) {
      const composition: TraditionsComposition | undefined = TRADITIONS_COMPOSITIONS[entry.id as Id];
      expect(traditionsCompositionOf(artisticIdentity(entry.id))).toBe(composition ?? null);
    }
  });
});

describe("the family's repères", () => {
  it.each(IDS)("%s: only what the family wrote, in its order, and a long text on its own paper", (id) => {
    const { getByTestId } = render(rubrique(id, entries(["Fleurs", "Blanches,\nsi possible."], [null, "Oui."], ["Le repas", LONG])));
    const section = getByTestId("traditions-cultural");
    expect(section.dataset.composition).toBe(id);
    const cards = [...section.querySelectorAll<HTMLElement>("[data-entry]")];
    expect(cards.map((card) => card.querySelector("h3")?.textContent ?? null)).toEqual(["Fleurs", null, "Le repas"]);
    expect(cards[0].querySelector("p")!.textContent).toBe("Blanches,\nsi possible.");
    expect(section.textContent).not.toMatch(/vestimentaire|enfants|couvre-chef|turban|kippa/i);
    for (const card of cards) expect([...card.querySelectorAll("[data-ornament]")].map((node) => (node as HTMLElement).dataset.ornament)).toEqual(["leaf"]);
    for (const ornament of section.querySelectorAll("[data-ornament]")) expect(ornament.getAttribute("aria-hidden")).toBe("true");
    expect(section.querySelector("[data-life-story-excerpt] p")!.textContent!.length).toBeLessThanOrEqual(240);

    fireEvent.click(screen.getByRole("button", { name: "Lire la suite — Le repas" }));
    const sheet = screen.getByRole("dialog", { name: "Le repas" });
    expect(sheet.dataset.dress).toBe(id);
    expect(sheet.querySelector("p")!.textContent!.replaceAll("\u00a0", " ")).toBe(LONG);
    const own = resources(TRADITIONS_COMPOSITIONS[id]);
    const used = [...sheet.getAttribute("style")!.matchAll(/url\("?([^")]+)"?\)/g)].map((match) => match[1]);
    expect(used.length).toBeGreaterThan(0);
    for (const src of used) expect(own).toContain(src);
  });

  it("240 characters stay whole, 241 are continued; two untitled repères are told apart", () => {
    const text = (n: number) => `${"mot ".repeat(80)}`.slice(0, n - 1) + "x";
    render(rubrique("epure-juif", entries(["A", text(240)], [null, `Premier ${text(241)}`], [null, `Second ${text(241)}`])));
    const names = screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"));
    expect(names).toHaveLength(2);
    expect(names[0]).toContain("Premier");
    expect(names[1]).toContain("Second");
  });

  it("without any repère, only the header and the closing words", () => {
    const { container } = render(rubrique("intemporel-indien", entries()));
    expect(container.querySelector("ul")).toBeNull();
    expect(container.querySelector("footer")).not.toBeNull();
  });
});
