// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { HeroContent } from "@/types/hero";
import { DECOR_FINGERPRINTS } from "@/config/decor-fingerprints";
import { epureNameScale, fitEpurePhraseScale, HERO_EPURE_LAYOUT } from "@/config/hero-epure-tokens";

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

  it("le texte est en HTML : nom, dates, phrase (deux compositions dessinées + une version accessible)", () => {
    const { container, getAllByText } = render(<HeroEpure hero={HERO} photo={PHOTO} language="fr" />);
    expect(getAllByText("Élise Martin")).toHaveLength(3);
    expect(getAllByText("1948 – 2023")).toHaveLength(1);
    expect(Array.from(container.querySelectorAll("[data-hero-epure-dates]"), (el) => el.textContent))
      .toEqual(["1948 – 2023", "1948 – 2023"]);
    expect(getAllByText("Toujours dans nos cœurs")).toHaveLength(3);
  });

  it("13-L3 — QG D3 : le nom est l'unique <h1>, donné une seule fois ; les compositions dessinées sont de présentation", () => {
    const { container, getByRole, getAllByRole } = render(<HeroEpure hero={HERO} photo={PHOTO} language="fr" />);
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(getByRole("heading", { level: 1 }).textContent).toBe("Élise Martin");
    for (const format of ["mobile", "desktop"]) {
      const text = container.querySelector(`[data-hero-epure-format='${format}'] [data-hero-epure-phrase-present]`);
      expect(text?.getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("13-L3 — le décor du format masqué n'est jamais téléchargé (papier et Line Art)", () => {
    const { container } = render(<HeroEpure hero={HERO} photo={PHOTO} language="fr" />);
    const expected = { mobile: "(min-width: 960px)", desktop: "(max-width: 959.98px)" } as const;
    for (const format of ["mobile", "desktop"] as const) {
      const pictures = container.querySelectorAll(`[data-hero-epure-format='${format}'] picture`);
      expect(pictures).toHaveLength(2);
      for (const picture of pictures) {
        const first = picture.querySelector("source");
        expect(first?.getAttribute("media")).toBe(expected[format]);
        expect(first?.getAttribute("srcset")).toMatch(/^data:image\/gif;base64,/);
      }
    }
  });

  it("13-L3 — Desktop sans phrase : le bloc garde les positions du master (séparateur ancré à y 473)", () => {
    const { container } = render(<HeroEpure hero={{ ...HERO, shortPhrase: null }} photo={PHOTO} language="fr" />);
    const desktop = container.querySelector<HTMLElement>("[data-hero-epure-format='desktop']");
    expect(desktop?.style.getPropertyValue("--epure-separator-bottom")).toBe("468");
    expect(desktop?.querySelector("[data-hero-epure-phrase-present]")?.getAttribute("data-hero-epure-phrase-present")).toBe("false");
    expect(container.querySelector("[data-hero-epure-phrase]")).toBeNull();
    const withPhrase = render(<HeroEpure hero={HERO} photo={PHOTO} language="fr" />).container;
    expect(withPhrase.querySelector("[data-hero-epure-phrase-present='true']")).not.toBeNull();
  });

  it("13-L3 — espacement des dates calibré sur la largeur d'encre du master", () => {
    const { container } = render(<HeroEpure hero={HERO} photo={PHOTO} language="fr" />);
    const spacing = (format: string) =>
      container.querySelector<HTMLElement>(`[data-hero-epure-format='${format}']`)?.style.getPropertyValue("--epure-dates-spacing");
    expect(spacing("mobile")).toBe("0.163em");
    expect(spacing("desktop")).toBe("0.22em");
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

  it("13-L3 — budget vertical : la phrase réduit jusqu'à 0,85 ; au-delà, seulement pour ne jamais sortir du canevas (plancher 0,6)", () => {
    // Dans le budget : rien ne change.
    expect(fitEpurePhraseScale(() => -1)).toEqual({ scale: 1, safeguard: false });
    // Budget dépassé de 10 px, résorbé à 0,9 : on s'arrête là.
    expect(fitEpurePhraseScale((scale, limit) => (limit === "budget" ? (scale - 0.9) * 100 : -50))).toEqual({ scale: 0.9, safeguard: false });
    // Budget toujours dépassé, mais dans le canevas : 0,85 et la marge de sécurité est consommée.
    expect(fitEpurePhraseScale((_scale, limit) => (limit === "budget" ? 20 : -20))).toEqual({ scale: 0.85, safeguard: false });
    // Hors du canevas même à 0,85 : garde-fou jusqu'à rentrer (0,7 ici).
    expect(fitEpurePhraseScale((scale, limit) => (limit === "budget" ? 40 : (scale - 0.7) * 100))).toEqual({ scale: 0.7, safeguard: true });
    // Jamais sous 0,6.
    expect(fitEpurePhraseScale(() => 999)).toEqual({ scale: 0.6, safeguard: true });
  });
});
