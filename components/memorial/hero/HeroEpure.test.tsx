// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { HeroContent } from "@/types/hero";
import { DECOR_FINGERPRINTS } from "@/config/decor-fingerprints";
import { epureNameScale, HERO_EPURE_LAYOUT } from "@/config/hero-epure-tokens";

vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
}));

const { HeroEpure } = await import("./HeroEpure");

afterEach(cleanup);

const MEDIA_ID = "cccccccc-cccc-4ccc-8ccc-000000000001";
const HERO: HeroContent = {
  displayName: "Élise Martin",
  birth: { precision: "year", year: 1948 },
  death: { precision: "year", year: 2023 },
  shortPhrase: "Toujours dans nos cœurs",
  photo: { mediaId: MEDIA_ID, crop: { focalX: 0.5, focalY: 0.5, zoom: 1 } },
};
const PHOTO = { readUrl: "https://storage.test/signed/epure" };

function photos(container: HTMLElement) {
  return [...container.querySelectorAll<HTMLImageElement>(`img[src='${PHOTO.readUrl}']`)];
}

describe("HeroEpure — Hero Épure Light V1.1 FINAL", () => {
  it("rend les deux formats (Mobile 941×1672, Desktop 1672×941) avec papier, masque, Line Art et séparateur empreintés", () => {
    const { container } = render(<HeroEpure hero={HERO} photo={PHOTO} language="fr" />);
    expect(container.querySelectorAll("[data-hero-epure-format]")).toHaveLength(2);
    const html = container.innerHTML;
    for (const key of [
      "epureHeroMobilePaper", "epureHeroMobileLineart", "epureHeroMobilePhotoMask", "epureHeroMobileSeparator",
      "epureHeroDesktopPaper", "epureHeroDesktopLineart", "epureHeroDesktopPhotoMask", "epureHeroDesktopSeparator",
    ] as const) {
      expect(html).toContain(DECOR_FINGERPRINTS[key].src);
    }
    expect(container.querySelector("[data-skin='epure'], [data-heritage-skin='epure']")).not.toBeNull();
  });

  it("le texte est en HTML : nom, dates, phrase", () => {
    const { getAllByText } = render(<HeroEpure hero={HERO} photo={PHOTO} language="fr" />);
    expect(getAllByText("Élise Martin")).toHaveLength(2);
    expect(getAllByText("1948 – 2023")).toHaveLength(2);
    expect(getAllByText("Toujours dans nos cœurs")).toHaveLength(2);
  });

  it("E2H : un seul cadrage ; le champ photo Desktop est la fenêtre mobile à 995 px de large", () => {
    expect(HERO_EPURE_LAYOUT.mobile.photoFieldPx).toEqual([0, 0, 941, 1040]);
    expect(HERO_EPURE_LAYOUT.desktop.photoFieldPx[2]).toBe(995);
    expect(HERO_EPURE_LAYOUT.desktop.photoFieldPx[3] / 995).toBeCloseTo(1040 / 941, 12);
    const { container } = render(<HeroEpure hero={HERO} photo={PHOTO} language="fr" />);
    const fields = [...container.querySelectorAll("foreignObject")].map((fo) => [fo.getAttribute("width"), fo.getAttribute("height")]);
    expect(fields[0]).toEqual(["941", "1040"]);
    expect(Number(fields[1][0])).toBe(995);
    const [mobile, desktop] = photos(container);
    expect(mobile.getAttribute("style")).toBe(desktop.getAttribute("style"));
  });

  it("lit le cadrage Épure ; sans lui, le prépositionnement (haut de la photo)", () => {
    const withEpure = { ...HERO, photo: { mediaId: MEDIA_ID, crop: HERO.photo!.crop, cropsBySkin: { epure: { focalX: 0.5, focalY: 0, zoom: 0.86 } } } };
    const { container } = render(<HeroEpure hero={withEpure} photo={PHOTO} language="fr" />);
    const img = photos(container)[0];
    expect(img.style.top).toBe("0%");
    // Photo non décodée (jsdom) : géométrie carrée, le plancher remonte à la
    // couverture horizontale 941/1040 — jamais de bande latérale.
    expect(parseFloat(img.style.height)).toBeCloseTo((100 * 941) / 1040, 6);
    // Sous-rempli : le bord bas libre se fond dans le papier.
    expect((img.parentElement as HTMLElement).style.maskImage).toContain("linear-gradient");
    cleanup();
    const { container: neutral } = render(<HeroEpure hero={HERO} photo={PHOTO} language="fr" />);
    const top = photos(neutral)[0];
    expect(top.style.top).toBe("0%");
    expect((top.parentElement as HTMLElement).style.maskImage).toBe("");
  });

  it("le cadrage Intemporel n'est jamais utilisé par Épure", () => {
    const intemporelOnly = { ...HERO, photo: { mediaId: MEDIA_ID, crop: { focalX: 0.5, focalY: 1, zoom: 2 } } };
    const { container } = render(<HeroEpure hero={intemporelOnly} photo={PHOTO} language="fr" />);
    expect(parseFloat(photos(container)[0].style.top)).toBe(0);
  });

  it("noms longs : nominal → 0,76 → 2 lignes → 0,68", () => {
    expect(epureNameScale("Élise Martin")).toBe(1);
    expect(epureNameScale("Marie-Hélène Dup")).toBeCloseTo(0.76, 2);
    expect(epureNameScale("Marie-Hélène Dupont-Lefèvre")).toBe(0.76);
    expect(epureNameScale("Marie-Hélène Dupont-Lefèvre de la Tour")).toBe(0.68);
  });
});
