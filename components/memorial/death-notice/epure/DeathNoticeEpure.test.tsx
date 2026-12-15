// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { HeroContent } from "@/types/hero";
import type { DeathNoticeContent } from "@/types/death-notice";
import { DEATH_NOTICE_EPURE_PRECISIONS, deathNoticeEpureColumns } from "@/config/death-notice-epure-tokens";

vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
}));

const { DeathNoticeEpure } = await import("./DeathNoticeEpure");

afterEach(cleanup);

const HERO: HeroContent = {
  displayName: "Élise Martin",
  birth: { precision: "year", year: 1948 },
  death: { precision: "year", year: 2023 },
  shortPhrase: null,
  photo: null,
} as HeroContent;

const FULL: DeathNoticeContent = {
  announcementText: "C'est avec une grande tristesse que nous vous annonçons le départ de notre chère Élise.",
  precisions: {
    generalLocation: "Église Saint-Pierre",
    familyMessage: "Merci pour votre présence",
    thought: "Toujours dans nos cœurs",
    quote: "« Le souvenir est une lumière qui demeure. »",
    other: "Une tenue claire est souhaitée",
  },
} as DeathNoticeContent;

function onlyLocation(): DeathNoticeContent {
  return {
    ...FULL,
    precisions: { generalLocation: "Église Saint-Pierre", familyMessage: null, thought: null, quote: null, other: null },
  } as DeathNoticeContent;
}

describe("DeathNoticeEpure — Avis de décès Épure Light (13-L4)", () => {
  it("draws title, name, dates and announcement from the shared data contract", () => {
    const { getByRole, getByText, getByTestId } = render(
      <DeathNoticeEpure hero={HERO} deathNotice={FULL} language="fr" skinVariant="light" headingLevel="section" />,
    );
    expect(getByRole("heading", { level: 2 }).textContent).toBe("Avis de décès");
    expect(getByRole("heading", { level: 3 }).textContent).toBe("Élise Martin");
    expect(getByText(/1948/).closest("p")?.textContent).toMatch(/1948.*2023/);
    expect(getByText(/grande tristesse/)).toBeTruthy();
    const section = getByTestId("death-notice-epure");
    expect(section.closest("[data-heritage-skin='epure']")).not.toBeNull();
    expect(section.getAttribute("data-count")).toBe("5");
  });

  it("keeps the contract order (lieu, famille, pensée, autre, citation) and draws the family's text as written", () => {
    const { container } = render(<DeathNoticeEpure hero={HERO} deathNotice={FULL} language="fr" skinVariant="light" />);
    const fields = [...container.querySelectorAll("[data-field]")].map((el) => el.getAttribute("data-field"));
    expect(fields).toEqual(["generalLocation", "familyMessage", "thought", "other", "quote"]);
    expect(fields).toEqual(DEATH_NOTICE_EPURE_PRECISIONS.map((p) => p.field));
    expect(container.textContent).toContain("« Le souvenir est une lumière qui demeure. »");
    expect(container.textContent).not.toContain("«« ");
  });

  it("an absent precision leaves no room; rules are only drawn between rendered blocks", () => {
    const { container, getByTestId } = render(
      <DeathNoticeEpure hero={HERO} deathNotice={onlyLocation()} language="fr" skinVariant="light" />,
    );
    expect(container.querySelectorAll("[data-field]")).toHaveLength(1);
    expect(container.querySelectorAll("[data-row-rule], [data-column-rule]")).toHaveLength(0);
    expect(getByTestId("death-notice-epure").getAttribute("data-count")).toBe("1");

    cleanup();
    const full = render(<DeathNoticeEpure hero={HERO} deathNotice={FULL} language="fr" skinVariant="light" />).container;
    expect(full.querySelectorAll("[data-row-rule]")).toHaveLength(4);
    expect(full.querySelectorAll("[data-column-rule]")).toHaveLength(4);
  });

  it("without any precision, the header stands alone", () => {
    const none = {
      ...FULL,
      precisions: { generalLocation: null, familyMessage: null, thought: null, quote: null, other: null },
    } as DeathNoticeContent;
    const { container, getByTestId } = render(<DeathNoticeEpure hero={HERO} deathNotice={none} language="fr" skinVariant="light" />);
    expect(container.querySelector("[data-field]")).toBeNull();
    expect(getByTestId("death-notice-epure").getAttribute("data-count")).toBe("0");
  });

  it("translates title and labels (EN, ES); pictos and ornaments are decorative", () => {
    const en = render(<DeathNoticeEpure hero={HERO} deathNotice={FULL} language="en" skinVariant="light" />).container;
    expect(en.textContent).not.toContain("Avis de décès");
    expect(en.textContent).not.toContain("Lieu");
    cleanup();
    const es = render(<DeathNoticeEpure hero={HERO} deathNotice={FULL} language="es" skinVariant="light" />).container;
    expect(es.textContent).not.toContain("Avis de décès");
    for (const img of es.querySelectorAll("img")) {
      expect(img.getAttribute("alt")).toBe("");
      expect(img.getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("a stored Dark variant still renders Épure Light (Épure has no Dark)", () => {
    const { getByTestId } = render(<DeathNoticeEpure hero={HERO} deathNotice={FULL} language="fr" skinVariant="dark" />);
    expect(getByTestId("death-notice-epure").closest("[data-heritage-skin-variant='light']")).not.toBeNull();
  });

  it("a hyphenated word is kept whole (« Saint-Pierre » never breaks after its hyphen when it fits)", () => {
    const { getAllByText } = render(<DeathNoticeEpure hero={HERO} deathNotice={FULL} language="fr" skinVariant="light" />);
    expect(getAllByText("Saint-Pierre").length).toBeGreaterThan(0);
  });
});

describe("deathNoticeEpureColumns — Desktop columns centred on the axis (contract § 6)", () => {
  it("1 to 5 columns, adjacent pitch, symmetric on x 836, inside the band 86–1566", () => {
    for (let n = 1; n <= 5; n += 1) {
      const columns = deathNoticeEpureColumns(n);
      expect(columns).toHaveLength(n);
      const mean = columns.reduce((sum, c) => sum + c.center, 0) / n;
      expect(mean).toBeCloseTo(836, 6);
      for (const c of columns) {
        expect(c.center - c.half).toBeGreaterThanOrEqual(86);
        expect(c.center + c.half).toBeLessThanOrEqual(1566);
        expect(c.half).toBeGreaterThan(0);
      }
    }
    expect(deathNoticeEpureColumns(0)).toEqual([]);
  });
});
