// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { HeroContent } from "@/types/hero";
import { HERO_PHOTO_RETRY_MS } from "./use-hero-image-size";

vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "v", className: "" }),
  Cormorant_Garamond: () => ({ variable: "v", className: "" }),
  La_Belle_Aurore: () => ({ variable: "v", className: "" }),
  EB_Garamond: () => ({ variable: "v", className: "" }),
  Playfair_Display: () => ({ variable: "v", className: "" }),
  Inter: () => ({ variable: "v", className: "" }),
}));
const { HeroIntemporel } = await import("./HeroIntemporel");
const { HeroEpure } = await import("./HeroEpure");

const PHOTO = { readUrl: "https://storage.test/sign/hero.jpg?token=1" };
const HERO = { displayName: "Jean Dupont", birth: null, death: null, shortPhrase: null, photo: { mediaId: "m", crop: { focalX: 0.5, focalY: 0.5, zoom: 1 } } } as unknown as HeroContent;
const photos = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLImageElement>(`img[src^="${PHOTO.readUrl}"]`));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/**
 * COR-01 — the family's photo is what the page is opened for: requested
 * first, asked for twice, and never replaced by a broken image or by its
 * own alternative text drawn over the composition.
 */
describe.each([
  ["Intemporel", HeroIntemporel],
  ["Épure", HeroEpure],
] as const)("COR-01 — the photo of the %s Hero", (name, Hero) => {
  const show = () => render(<Hero hero={HERO} photo={PHOTO} skinVariant="light" language="fr" />);

  it("is requested ahead of every decor", () => {
    const { container } = show();
    expect(photos(container).length).toBeGreaterThan(0);
    for (const img of photos(container)) expect(img.getAttribute("fetchpriority")).toBe("high");
  });

  it("is asked for once more after an error, and says so soberly only after the second", () => {
    const { container } = show();
    const [img] = photos(container);
    const asked = vi.spyOn(img, "src", "set");
    fireEvent.error(img);
    fireEvent.error(img); // the same failure, reported twice
    expect(asked).not.toHaveBeenCalled();
    expect(container.querySelector("[data-hero-photo-unavailable]")).toBeNull();
    act(() => void vi.advanceTimersByTime(HERO_PHOTO_RETRY_MS));
    expect(asked).toHaveBeenCalledExactlyOnceWith(`${PHOTO.readUrl}&retry=1`);
    expect(container.querySelector("[data-hero-photo-unavailable]")).toBeNull();

    fireEvent.error(img);
    act(() => void vi.advanceTimersByTime(HERO_PHOTO_RETRY_MS * 4));
    expect(asked).toHaveBeenCalledOnce();
    expect(container.querySelector("[data-hero-photo-unavailable]")?.textContent).toBeTruthy();
    for (const photo of photos(container)) expect(photo.getAttribute("data-hero-photo")).toBe("unavailable");

    fireEvent.load(img);
    expect(container.querySelector("[data-hero-photo-unavailable]")).toBeNull();
  });

  it("keeps its alternative text for assistive technologies", () => {
    const { container } = show();
    if (name === "Intemporel") for (const img of photos(container)) expect(img.alt).not.toBe("");
    else expect(container.querySelector('[role="img"][aria-label]')).toBeTruthy();
  });
});

it("COR-01 — the alternative text is never painted over the Intemporel composition", () => {
  const css = readFileSync(path.join(process.cwd(), "components/memorial/hero/HeroIntemporel.module.css"), "utf8");
  expect(css).toMatch(/\.photoImage \{[^}]*color: transparent;/);
});
