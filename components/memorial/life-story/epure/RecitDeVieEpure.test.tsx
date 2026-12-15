// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { MemorialContent } from "@/types/memorial";
import { RECIT_EPURE_PAPER } from "@/config/recit-de-vie-epure-tokens";

vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
}));

const { RecitDeVieEpure } = await import("./RecitDeVieEpure");

afterEach(cleanup);

const CONTENT = {
  hero: { displayName: "Élise" },
  personWords: { text: "Une femme généreuse et lumineuse." },
  lovedThings: { text: "Le jardin, les livres et les dimanches en famille." },
  legacy: { text: "Une tendresse qui restera toujours avec nous." },
} as unknown as MemorialContent;

describe("RecitDeVieEpure — Récit de vie Épure Light (13-L4)", () => {
  it("three fixed chapters 01–03, the family's texts, the V2 titles", () => {
    const { container, getByRole, getAllByRole } = render(<RecitDeVieEpure content={CONTENT} language="fr" skinVariant="light" />);
    expect(getByRole("heading", { level: 2 }).textContent).toBe("Récit de vie");
    expect(getAllByRole("heading", { level: 3 })).toHaveLength(3);
    const chapters = [...container.querySelectorAll("[data-matter]")];
    expect(chapters.map((c) => c.getAttribute("data-matter"))).toEqual(["a10", "a11", "a12"]);
    expect(chapters.map((c) => c.querySelector("[aria-hidden='true']")?.textContent)).toEqual(["01", "02", "03"]);
    expect(container.textContent).toContain("Le jardin, les livres et les dimanches en famille.");
    expect(container.textContent).toContain("Élise");
    expect(container.querySelectorAll("hr")).toHaveLength(2);
  });

  it("an empty matter keeps its chapter with HERITAGE's fallback (V2 engine)", () => {
    const partial = { hero: { displayName: "Élise" }, personWords: { text: "Une femme généreuse." } } as unknown as MemorialContent;
    const { container } = render(<RecitDeVieEpure content={partial} language="fr" skinVariant="light" />);
    const flags = [...container.querySelectorAll("[data-matter]")].map((c) => c.getAttribute("data-fallback"));
    expect(flags).toEqual(["false", "true", "true"]);
  });

  it("without a name, the nameless introduction", () => {
    const { container } = render(
      <RecitDeVieEpure content={{ ...CONTENT, hero: undefined } as unknown as MemorialContent} language="fr" skinVariant="light" />,
    );
    expect(container.textContent).not.toContain("Élise");
  });

  it("EN / ES titles; Épure Light scope even for a stored Dark", () => {
    const en = render(<RecitDeVieEpure content={CONTENT} language="en" skinVariant="dark" />);
    expect(en.getByRole("heading", { level: 2 }).textContent).not.toBe("Récit de vie");
    expect(en.getByTestId("recit-de-vie-epure").closest("[data-heritage-skin='epure'][data-heritage-skin-variant='light']")).not.toBeNull();
    cleanup();
    const es = render(<RecitDeVieEpure content={CONTENT} language="es" skinVariant="light" />);
    expect(es.getByRole("heading", { level: 2 }).textContent).not.toBe("Récit de vie");
  });

  it("the petrol-blue paper takes no soft-light noise (it would lighten the extension)", () => {
    expect(RECIT_EPURE_PAPER.mobile.noiseAlpha).toBe(0);
    expect(RECIT_EPURE_PAPER.desktop.noiseAlpha).toBe(0);
  });
});
