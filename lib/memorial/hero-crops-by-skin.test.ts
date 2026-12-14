import { describe, expect, it } from "vitest";
import {
  HERO_CROP_COVER_PROFILE,
  HERO_CROP_PROFILES,
  HERO_EPURE_CROP_WINDOW_RATIO,
  HERO_EPURE_DESKTOP_VISIBLE_SHARE,
  EPURE_DEFAULT_HERO_CROP,
  NEUTRAL_HERO_CROP,
  clampHeroCropZoom,
  isHeroCropUnderfilled,
  minHeroCropZoom,
  panHeroCrop,
  resolveHeroCropGeometry,
  zoomHeroCrop,
} from "./hero-crop-geometry";
import {
  HERO_CROP_ZOOM_FLOOR,
  heroCropsRespectFloors,
  parseHeroContent,
  readHeroCollectionCrop,
  setHeroCollectionCrop,
  setHeroCrop,
} from "./hero";
import { EMPTY_HERO_CONTENT, type HeroContent } from "@/types/hero";

/**
 * 13-L2 — double cadrage : profils de fenêtre, planchers de dézoom,
 * stockage additif `hero.photo.cropsBySkin`.
 */

const PORTRAIT = { naturalWidth: 1800, naturalHeight: 2400 }; // 3:4
const LANDSCAPE = { naturalWidth: 2400, naturalHeight: 1600 }; // 3:2
const NARROW = { naturalWidth: 1000, naturalHeight: 3000 }; // 1:3
const SQUARE = { naturalWidth: 1200, naturalHeight: 1200 };
const PO_PHOTO = { naturalWidth: 678, naturalHeight: 452 }; // photo de l'étude « portrait barbu »
const MEDIA_ID = "11111111-1111-4111-8111-111111111111";

function heroWithPhoto(photo: HeroContent["photo"]): HeroContent {
  return { ...EMPTY_HERO_CONTENT, displayName: "Jeanne", photo };
}

describe("profils de cadrage", () => {
  it("le profil historique est inchangé : 4:5, plancher 1", () => {
    expect(HERO_CROP_COVER_PROFILE).toEqual({ windowRatio: 4 / 5, minZoom: 1 });
  });

  it("Intemporel 4:5 plancher 0,85 ; Épure 941:1040 plancher 0,86", () => {
    expect(HERO_CROP_PROFILES.intemporel).toEqual({ windowRatio: 0.8, minZoom: 0.85 });
    expect(HERO_CROP_PROFILES.epure.windowRatio).toBeCloseTo(941 / 1040, 12);
    expect(HERO_CROP_PROFILES.epure.minZoom).toBe(0.86);
  });

  it("les planchers du modèle et de la géométrie sont les mêmes", () => {
    expect(HERO_CROP_ZOOM_FLOOR.intemporel).toBe(HERO_CROP_PROFILES.intemporel.minZoom);
    expect(HERO_CROP_ZOOM_FLOOR.epure).toBe(HERO_CROP_PROFILES.epure.minZoom);
  });

  it("E2H : le Desktop montre ≈ 85,6 % de la hauteur de la fenêtre mobile", () => {
    expect(HERO_EPURE_CROP_WINDOW_RATIO).toBeCloseTo(0.9048, 4);
    expect(HERO_EPURE_DESKTOP_VISIBLE_SHARE).toBeCloseTo(0.8557, 4);
  });

  it("prépositionnement Épure : haut de la photo, centré, zoom de couverture", () => {
    expect(EPURE_DEFAULT_HERO_CROP).toEqual({ focalX: 0.5, focalY: 0, zoom: 1 });
  });
});

describe("géométrie historique : bit pour bit sans profil", () => {
  for (const image of [PORTRAIT, LANDSCAPE, NARROW]) {
    for (const crop of [NEUTRAL_HERO_CROP, { focalX: 0.1, focalY: 0.9, zoom: 2.2 }, { focalX: 0.5, focalY: 0.5, zoom: 0.5 }]) {
      it(`${image.naturalWidth}x${image.naturalHeight} zoom ${crop.zoom}`, () => {
        expect(resolveHeroCropGeometry(image, crop)).toEqual(resolveHeroCropGeometry(image, crop, HERO_CROP_COVER_PROFILE));
        const g = resolveHeroCropGeometry(image, crop);
        expect(g.widthPercent).toBeGreaterThanOrEqual(100);
        expect(g.heightPercent).toBeGreaterThanOrEqual(100);
        expect(isHeroCropUnderfilled(g)).toBe(false);
      });
    }
  }

  it("un recadrage historique (zoom ≥ 1) a le même rendu avec le profil Intemporel", () => {
    const crop = { focalX: 0.3, focalY: 0.7, zoom: 1.4 };
    expect(resolveHeroCropGeometry(PORTRAIT, crop, HERO_CROP_PROFILES.intemporel))
      .toEqual(resolveHeroCropGeometry(PORTRAIT, crop));
  });
});

describe("dézoom sous le seuil de couverture", () => {
  it("photo plus large que la fenêtre : plancher effectif = plancher du profil", () => {
    expect(minHeroCropZoom(SQUARE, HERO_CROP_PROFILES.intemporel)).toBe(0.85);
    expect(minHeroCropZoom(PO_PHOTO, HERO_CROP_PROFILES.intemporel)).toBe(0.85);
    expect(minHeroCropZoom(PO_PHOTO, HERO_CROP_PROFILES.epure)).toBe(0.86);
  });

  it("carré en Épure : le plancher remonte à la couverture horizontale (941/1040)", () => {
    expect(minHeroCropZoom(SQUARE, HERO_CROP_PROFILES.epure)).toBeCloseTo(941 / 1040, 12);
  });

  it("photo plus étroite que la fenêtre (3:4, 1:3) : jamais sous 1, pas de bandes latérales", () => {
    expect(minHeroCropZoom(PORTRAIT, HERO_CROP_PROFILES.intemporel)).toBe(1);
    expect(minHeroCropZoom(NARROW, HERO_CROP_PROFILES.epure)).toBe(1);
    expect(clampHeroCropZoom(0.85, HERO_CROP_PROFILES.intemporel, NARROW)).toBe(1);
  });

  it("paysage : la largeur couvre toujours la fenêtre", () => {
    for (const profile of [HERO_CROP_PROFILES.intemporel, HERO_CROP_PROFILES.epure]) {
      const g = resolveHeroCropGeometry(LANDSCAPE, { focalX: 0.5, focalY: 0.5, zoom: 0.5 }, profile);
      expect(g.widthPercent).toBeGreaterThanOrEqual(100 - 1e-9);
    }
  });

  it("sous 1, la photo reste ancrée en haut ; l'espace libéré est en bas", () => {
    const g = resolveHeroCropGeometry(SQUARE, { focalX: 0.5, focalY: 0.8, zoom: 0.85 }, HERO_CROP_PROFILES.intemporel);
    expect(g.topPercent).toBe(0);
    expect(g.heightPercent).toBeCloseTo(85, 9);
    expect(isHeroCropUnderfilled(g)).toBe(true);
  });

  it("le zoom est borné : jamais sous le plancher, jamais au-dessus de 3", () => {
    expect(clampHeroCropZoom(0.5, HERO_CROP_PROFILES.intemporel)).toBe(0.85);
    expect(clampHeroCropZoom(0.5, HERO_CROP_PROFILES.epure)).toBe(0.86);
    expect(clampHeroCropZoom(9, HERO_CROP_PROFILES.epure)).toBe(3);
    expect(clampHeroCropZoom(Number.NaN, HERO_CROP_PROFILES.intemporel)).toBe(1);
  });

  it("dézoomer puis rezoomer conserve l'intention verticale", () => {
    const start = { focalX: 0.5, focalY: 0.5, zoom: 1.2 };
    const out = zoomHeroCrop(PO_PHOTO, start, 0.86, HERO_CROP_PROFILES.epure);
    expect(out.zoom).toBe(0.86);
    expect(out.focalY).toBe(0.5);
    const back = zoomHeroCrop(PO_PHOTO, out, 1.2, HERO_CROP_PROFILES.epure);
    expect(back.focalY).toBeCloseTo(0.5, 9);
  });

  it("le déplacement vertical est neutre quand la photo est sous-remplie", () => {
    const crop = { focalX: 0.5, focalY: 0.4, zoom: 0.9 };
    const moved = panHeroCrop(SQUARE, crop, 0, 20, HERO_CROP_PROFILES.intemporel);
    expect(moved.focalY).toBe(0.4);
  });
});

describe("cropsBySkin — lecture", () => {
  it("absent sur un Hero historique : forme inchangée", () => {
    const parsed = parseHeroContent({ photo: { mediaId: MEDIA_ID, crop: NEUTRAL_HERO_CROP } });
    expect(parsed.ok && parsed.hero.photo).toEqual({ mediaId: MEDIA_ID, crop: NEUTRAL_HERO_CROP });
  });

  it("accepte { epure }", () => {
    const parsed = parseHeroContent({ photo: { mediaId: MEDIA_ID, crop: null, cropsBySkin: { epure: EPURE_DEFAULT_HERO_CROP } } });
    expect(parsed.ok && parsed.hero.photo?.cropsBySkin).toEqual({ epure: EPURE_DEFAULT_HERO_CROP });
  });

  for (const bad of [null, [], { intemporel: NEUTRAL_HERO_CROP }, { epure: null }, { epure: { focalX: 2, focalY: 0, zoom: 1 } }, "x"]) {
    it(`refuse ${JSON.stringify(bad)}`, () => {
      expect(parseHeroContent({ photo: { mediaId: MEDIA_ID, crop: null, cropsBySkin: bad } }).ok).toBe(false);
    });
  }
});

describe("cropsBySkin — écriture et planchers", () => {
  const base = heroWithPhoto({ mediaId: MEDIA_ID, crop: { focalX: 0.4, focalY: 0.4, zoom: 1.1 } });

  it("Épure s'écrit sans toucher au cadrage Intemporel", () => {
    const result = setHeroCollectionCrop(base, "epure", { focalX: 0.5, focalY: 0, zoom: 0.86 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.hero.photo?.crop).toEqual(base.photo?.crop);
    expect(readHeroCollectionCrop(result.hero, "epure")).toEqual({ focalX: 0.5, focalY: 0, zoom: 0.86 });
    expect(readHeroCollectionCrop(result.hero, "intemporel")).toEqual(base.photo?.crop);
  });

  it("Intemporel s'écrit sans toucher au cadrage Épure", () => {
    const withEpure = setHeroCollectionCrop(base, "epure", EPURE_DEFAULT_HERO_CROP);
    if (!withEpure.ok) throw new Error("setup");
    const result = setHeroCrop(withEpure.hero, { focalX: 0.5, focalY: 0.5, zoom: 0.85 });
    expect(result.ok && result.hero.photo?.cropsBySkin).toEqual({ epure: EPURE_DEFAULT_HERO_CROP });
  });

  it("null efface la clé Épure et rend la forme historique", () => {
    const withEpure = setHeroCollectionCrop(base, "epure", EPURE_DEFAULT_HERO_CROP);
    if (!withEpure.ok) throw new Error("setup");
    const cleared = setHeroCollectionCrop(withEpure.hero, "epure", null);
    expect(cleared.ok && cleared.hero.photo).toEqual(base.photo);
    expect(cleared.ok && Object.prototype.hasOwnProperty.call(cleared.hero.photo, "cropsBySkin")).toBe(false);
  });

  it("refuse sous le plancher et au-dessus de 3", () => {
    expect(setHeroCrop(base, { focalX: 0.5, focalY: 0.5, zoom: 0.84 }).ok).toBe(false);
    expect(setHeroCollectionCrop(base, "epure", { focalX: 0.5, focalY: 0, zoom: 0.85 }).ok).toBe(false);
    expect(setHeroCollectionCrop(base, "epure", { focalX: 0.5, focalY: 0, zoom: 3.01 }).ok).toBe(false);
    expect(setHeroCrop(base, { focalX: 0.5, focalY: 0.5, zoom: 0.85 }).ok).toBe(true);
    expect(setHeroCollectionCrop(base, "epure", { focalX: 0.5, focalY: 0, zoom: 0.86 }).ok).toBe(true);
  });

  it("sans photo : no-op, comme le setHeroCrop historique", () => {
    const empty = heroWithPhoto(null);
    expect(setHeroCollectionCrop(empty, "epure", EPURE_DEFAULT_HERO_CROP)).toEqual({ ok: true, hero: empty });
  });

  it("heroCropsRespectFloors", () => {
    expect(heroCropsRespectFloors(base)).toBe(true);
    expect(heroCropsRespectFloors(heroWithPhoto({ mediaId: MEDIA_ID, crop: { focalX: 0.5, focalY: 0.5, zoom: 0.8 } }))).toBe(false);
    expect(heroCropsRespectFloors(heroWithPhoto({ mediaId: MEDIA_ID, crop: null, cropsBySkin: { epure: { focalX: 0.5, focalY: 0, zoom: 0.855 } } }))).toBe(false);
    expect(heroCropsRespectFloors(heroWithPhoto(null))).toBe(true);
  });
});
