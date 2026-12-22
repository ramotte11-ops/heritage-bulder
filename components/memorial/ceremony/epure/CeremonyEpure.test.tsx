// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { CeremonyContent } from "@/types/ceremony";
import { CEREMONY_EPURE_GEOMETRY } from "@/config/ceremony-epure-tokens";

vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
}));

const { CeremonyEpure } = await import("./CeremonyEpure");

afterEach(cleanup);

const MASTER: CeremonyContent = {
  date: "2026-11-14",
  time: "18:30",
  venueName: "Église Saint-Pierre",
  address: "38 rue de Cléry\nParis",
  access: "Un parking est à votre disposition à proximité.",
  note: null,
  programme: [
    { id: "m1", time: "18:00", label: "Accueil des proches", detail: "salle paroissiale" },
    { id: "m2", time: "18:30", label: "Cérémonie", detail: null },
  ],
};

const EMPTY: CeremonyContent = { date: null, time: null, venueName: null, address: null, access: null, note: null };

function cards(container: HTMLElement) {
  return [...container.querySelectorAll("[data-card]")].map((el) => el.getAttribute("data-card"));
}

describe("CeremonyEpure — Cérémonie Épure Light (13-L4)", () => {
  it("draws the four cartouches of the Master, in order, with the V2 texts", () => {
    const { container, getByRole, getAllByRole } = render(
      <CeremonyEpure ceremony={MASTER} language="fr" skinVariant="light" headingLevel="section" />,
    );
    expect(cards(container)).toEqual(["dateTime", "place", "programme", "practical"]);
    expect(getByRole("heading", { level: 2 }).textContent).toBe("Cérémonie");
    expect(getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Date et heure",
      "Lieu de la cérémonie",
      "Le déroulement",
      "Informations pratiques",
    ]);
    expect(container.textContent).toContain("En son honneur");
    expect(container.textContent).toContain("Tous unis dans sa mémoire");
    expect(container.textContent?.replace(/\u00a0/g, " ")).toContain("18 h 30");
    expect(container.querySelector("[data-testid='ceremony-epure']")?.closest("[data-heritage-skin='epure']")).not.toBeNull();
  });

  it("no ghost cartouche: each exists only with its fields", () => {
    const onlyVenue = render(<CeremonyEpure ceremony={{ ...EMPTY, venueName: "Crématorium" }} language="fr" skinVariant="light" />);
    expect(cards(onlyVenue.container)).toEqual(["place"]);
    expect(onlyVenue.container.querySelector("a")).toBeNull();
    cleanup();
    const onlyTime = render(<CeremonyEpure ceremony={{ ...EMPTY, time: "10:00" }} language="fr" skinVariant="light" />);
    expect(cards(onlyTime.container)).toEqual(["dateTime"]);
    expect(onlyTime.container.querySelector("[data-alone]")).not.toBeNull();
    cleanup();
    const none = render(<CeremonyEpure ceremony={EMPTY} language="fr" skinVariant="light" />);
    expect(cards(none.container)).toEqual([]);
    expect(none.getByTestId("ceremony-epure").getAttribute("data-count")).toBe("0");
  });

  it("the map link exists only with an address and searches what the family wrote", () => {
    const { container } = render(<CeremonyEpure ceremony={MASTER} language="fr" skinVariant="light" />);
    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toContain("https://www.google.com/maps/search/?api=1&query=");
    expect(decodeURIComponent(link?.getAttribute("href") ?? "")).toContain("Église Saint-Pierre, 38 rue de Cléry, Paris");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("programme: one entry per moment, the time column only when a moment has a time", () => {
    const timed = render(<CeremonyEpure ceremony={MASTER} language="fr" skinVariant="light" />).container;
    expect(timed.querySelectorAll("[data-moment]")).toHaveLength(2);
    expect(timed.querySelector("ol")?.getAttribute("data-timed")).toBe("true");
    expect(timed.querySelectorAll("[data-moment][data-note]")).toHaveLength(1);
    cleanup();
    const untimed = render(
      <CeremonyEpure
        ceremony={{ ...EMPTY, programme: [{ id: "a", time: null, label: "Recueillement", detail: null }] }}
        language="fr"
        skinVariant="light"
      />,
    ).container;
    expect(untimed.querySelector("ol")?.getAttribute("data-timed")).toBe("false");
    expect(untimed.querySelector("time")).toBeNull();
  });

  it("EN and ES: HERITAGE texts translated, family texts untouched", () => {
    const en = render(<CeremonyEpure ceremony={MASTER} language="en" skinVariant="light" />).container;
    expect(en.textContent).toContain("Ceremony");
    expect(en.textContent?.replace(/\u00a0/g, " ")).toContain("6:30 PM");
    expect(en.textContent).toContain("Accueil des proches");
    cleanup();
    const es = render(<CeremonyEpure ceremony={MASTER} language="es" skinVariant="light" />).container;
    expect(es.textContent).toContain("Ceremonia");
    expect(es.textContent).toContain("18:30");
  });

  it("ornaments and pictos are decorative; a stored Dark renders Épure Light", () => {
    const { container, getByTestId } = render(<CeremonyEpure ceremony={MASTER} language="fr" skinVariant="dark" />);
    for (const img of container.querySelectorAll("img")) {
      expect(img.getAttribute("alt")).toBe("");
      expect(img.getAttribute("aria-hidden")).toBe("true");
    }
    expect(getByTestId("ceremony-epure").closest("[data-heritage-skin-variant='light']")).not.toBeNull();
  });
});

describe("CEREMONY_EPURE_GEOMETRY — package baselines", () => {
  it("every distance is a finite number; Desktop and Mobile share the same keys", () => {
    const { lines: _m, ...mobile } = CEREMONY_EPURE_GEOMETRY.mobile;
    const { lines: _d, ...desktop } = CEREMONY_EPURE_GEOMETRY.desktop;
    expect(Object.keys(mobile).sort()).toEqual(Object.keys(desktop).sort());
    for (const value of [...Object.values(mobile), ...Object.values(desktop)]) expect(Number.isFinite(value)).toBe(true);
    void _m;
    void _d;
  });
});
