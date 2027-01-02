// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DECOR_DERIVATIVES } from "@/config/decor-derivatives";
import type { TraditionsContent } from "@/types/traditions";

/** 13-B.08 — the 240-character rule in the universal rubriques. */
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "font-mock", className: "" });
  return { Allura: font, Playfair_Display: font, Inter: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font };
});
const { TraditionsEpure } = await import("./epure/TraditionsEpure");
const { TraditionsV2 } = await import("./v2/TraditionsV2");
const dialogProto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal?: () => void };
dialogProto.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
afterEach(cleanup);

const LONG = `Première ligne,\nseconde ligne.\n\n${"La grande table se dressait pour tous. ".repeat(60)}Fin.`;
const entries = (...own: [string | null, string][]): TraditionsContent => ({
  entries: own.map(([title, text], index) => ({ id: `r${index}`, origin: "custom", suggestionId: null, title, text })),
});
/** COR-01 — a derivative stands for its Master. */
const MASTER_OF = Object.fromEntries(Object.entries(DECOR_DERIVATIVES).map(([master, avif]) => [avif, master]));

const rubrique = (id: string, traditions: TraditionsContent) =>
  id === "epure" ? <TraditionsEpure traditions={traditions} language="fr" skinVariant="light" /> : <TraditionsV2 traditions={traditions} language="fr" skinVariant={id as "light" | "dark"} />;

describe.each(["light", "dark", "epure"])("universal Traditions & repères, %s", (id) => {
  it("a short text is the family's own, unchanged, without any button", () => {
    const exact = `${"mot ".repeat(59)}mot.`;
    expect(exact).toHaveLength(240);
    const { container } = render(rubrique(id, entries(["A", "Blanches,\nsi possible !"], [null, exact])));
    expect([...container.querySelectorAll("li p")].map((p) => p.textContent)).toEqual(["Blanches,\nsi possible !", exact]);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("a longer one shows its beginning, and its whole in a sheet of the same identity", () => {
    const { container } = render(rubrique(id, entries(["Le repas", LONG], [null, `Sans titre : ${LONG}`])));
    for (const p of container.querySelectorAll("li p")) expect(p.textContent!.length).toBeLessThanOrEqual(240);
    const [first, second] = screen.getAllByRole("button");
    expect(second.getAttribute("aria-label")).toContain("Sans titre");
    fireEvent.click(first);
    const sheet = screen.getByRole("dialog", { name: "Le repas" });
    expect(sheet.dataset.dress).toBe(`traditions-${id}`);
    expect(sheet.querySelector("p")!.textContent!.replaceAll("\u00a0", " ")).toBe(LONG);
    const used = [...sheet.getAttribute("style")!.matchAll(/url\("?([^")]+)"?\)/g)].map((match) => MASTER_OF[match[1]] ?? match[1]);
    expect(used.length).toBeGreaterThan(0);
    for (const src of used) expect(src).toMatch(id === "epure" ? /\/traditions\/epure\// : new RegExp(`/traditions/v2/(mobile|desktop)/${id}/`));
  });
});
