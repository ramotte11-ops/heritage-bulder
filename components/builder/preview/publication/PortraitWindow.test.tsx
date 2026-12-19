// @vitest-environment jsdom

import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PublicationRecap } from "@/lib/memorial/publication-recap";
import { HERO_CROP_PROFILES, resolveHeroCropGeometry } from "@/lib/memorial/hero-crop-geometry";
import { PublicationInvitation } from "./publication-parts";

vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
}));

afterEach(cleanup);

function recapWith(crop: { focalX: number; focalY: number; zoom: number }, cropProfile: "intemporel" | "epure"): PublicationRecap {
  return {
    ambiance: "light",
    portrait: { name: "Rani Facteur", birth: null, death: null, photoUrl: "https://storage.test/hero", focal: { x: crop.focalX, y: crop.focalY }, crop, cropProfile },
  } as unknown as PublicationRecap;
}

function loaded(container: HTMLElement, naturalWidth: number, naturalHeight: number): HTMLImageElement {
  const img = container.querySelector("figure img") as HTMLImageElement;
  Object.defineProperty(img, "naturalWidth", { configurable: true, value: naturalWidth });
  Object.defineProperty(img, "naturalHeight", { configurable: true, value: naturalHeight });
  fireEvent.load(img);
  return img;
}

/** T2-UX lot 3 — UX-08: the Polaroid frames the portrait as the Hero does. */
describe("PublicationInvitation — portrait framing", () => {
  it("places the photo with the Hero's own geometry (focal point AND zoom) in Intemporel's 4:5 window", () => {
    const crop = { focalX: 0.3, focalY: 0.2, zoom: 2 };
    const { container } = render(<PublicationInvitation language="fr" recap={recapWith(crop, "intemporel")} title="Votre hommage est prêt." state="invite" />);
    const window = container.querySelector("[data-portrait-crop]") as HTMLElement;
    expect(window.getAttribute("data-portrait-crop")).toBe("intemporel");
    expect(window.style.aspectRatio).toBe(`${4 / 5} / 1`);
    const img = loaded(container, 1200, 900);
    const expected = resolveHeroCropGeometry({ naturalWidth: 1200, naturalHeight: 900 }, crop, HERO_CROP_PROFILES.intemporel);
    expect(img.hasAttribute("data-portrait-framed")).toBe(true);
    expect(img.style.width).toBe(`${expected.widthPercent}%`);
    expect(img.style.left).toBe(`${expected.leftPercent}%`);
    expect(img.style.top).toBe(`${expected.topPercent}%`);
  });

  it("uses Épure's own window for an Épure tribute", () => {
    const crop = { focalX: 0.5, focalY: 0, zoom: 1 };
    const { container } = render(<PublicationInvitation language="fr" recap={recapWith(crop, "epure")} title="Votre hommage est prêt." state="invite" />);
    expect((container.querySelector("[data-portrait-crop]") as HTMLElement).style.aspectRatio).toBe(`${941 / 1040} / 1`);
    const img = loaded(container, 800, 1200);
    const expected = resolveHeroCropGeometry({ naturalWidth: 800, naturalHeight: 1200 }, crop, HERO_CROP_PROFILES.epure);
    expect(img.style.height).toBe(`${expected.heightPercent}%`);
  });

  it("before the photo's size is known, keeps the focal point rather than an invented frame", () => {
    const { container } = render(<PublicationInvitation language="fr" recap={recapWith({ focalX: 0.25, focalY: 0.75, zoom: 1.5 }, "intemporel")} title="t" state="invite" />);
    const img = container.querySelector("figure img") as HTMLImageElement;
    expect(img.hasAttribute("data-portrait-framed")).toBe(false);
    expect(img.style.objectPosition).toBe("25% 75%");
  });
});
