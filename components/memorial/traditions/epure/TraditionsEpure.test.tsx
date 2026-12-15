// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { TraditionEntry, TraditionsContent } from "@/types/traditions";

vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
}));

const { TraditionsEpure } = await import("./TraditionsEpure");

afterEach(cleanup);

function entry(n: number, title: string | null, text: string): TraditionEntry {
  return { id: `entry-${n}`, title, text } as TraditionEntry;
}

function traditions(...entries: TraditionEntry[]): TraditionsContent {
  return { entries } as TraditionsContent;
}

describe("TraditionsEpure — Traditions & repères Épure Light (13-L4)", () => {
  it("one card per repère, in the family's order, texts untouched", () => {
    const entries = [entry(1, "Tenue", "Des couleurs claires."), entry(2, null, "Pas de fleurs."), entry(3, "Enfants", "Bienvenus.")];
    const { container, getAllByRole } = render(
      <TraditionsEpure traditions={traditions(...entries)} language="fr" skinVariant="light" headingLevel="section" />,
    );
    const cards = [...container.querySelectorAll("[data-entry]")];
    expect(cards.map((c) => c.getAttribute("data-entry"))).toEqual(["entry-1", "entry-2", "entry-3"]);
    expect(cards.map((c) => c.querySelector("p")?.textContent)).toEqual(entries.map((e) => e.text));
    expect(getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Tenue", "Enfants"]);
    expect(cards[1].getAttribute("data-titled")).toBe("false");
  });

  it("any number of repères, one generic picto each", () => {
    const many = Array.from({ length: 7 }, (_, i) => entry(i, `Repère ${i}`, "Texte."));
    const { container, getByTestId } = render(<TraditionsEpure traditions={traditions(...many)} language="fr" skinVariant="light" />);
    expect(container.querySelectorAll("[data-entry]")).toHaveLength(7);
    const pictos = new Set([...container.querySelectorAll("[data-entry] img")].map((img) => img.getAttribute("src")));
    expect(pictos.size).toBe(1);
    expect(getByTestId("traditions-epure").getAttribute("data-count")).toBe("7");
  });

  it("translated HERITAGE texts; decorative images; Épure Light even for a stored Dark", () => {
    const { container, getByTestId } = render(
      <TraditionsEpure traditions={traditions(entry(1, "Tenue", "Clair."))} language="en" skinVariant="dark" />,
    );
    expect(container.textContent).not.toContain("Traditions & repères");
    for (const img of container.querySelectorAll("img")) expect(img.getAttribute("alt")).toBe("");
    expect(getByTestId("traditions-epure").closest("[data-heritage-skin-variant='light']")).not.toBeNull();
  });
});
