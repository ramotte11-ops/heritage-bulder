import type { CSSProperties } from "react";
import { avisNameSerif, ebGaramondItalic, offeringsMediumSerif } from "@/components/builder/fonts";
import { galleryAlbumTitle, galleryTitleTops, GALLERY_TITLE, type GalleryComposition } from "@/config/gallery-compositions";
import styles from "./GalleryCultural.module.css";

/**
 * 13-B.08 — the HERITAGE title of a cultural Gallery, under the symbol the
 * decor carries (the symbol and the rules are never text). `unit` is one
 * canvas px: the header keeps the exact place of the mock-up at any width.
 */
export function GalleryTitle({ composition, format, title, subtitle, unit = "var(--k)", zIndex }: {
  composition: GalleryComposition;
  format: "mobile" | "desktop";
  title: string;
  /** Null: the Album, which has none. */
  subtitle: string | null;
  unit?: string;
  zIndex: number;
}) {
  const t = subtitle === null ? galleryAlbumTitle(composition.collection, format) : GALLERY_TITLE[composition.collection][format];
  const tops = galleryTitleTops(t);
  const ink = format === "desktop" ? composition.desktopInk : composition.ink;
  const u = (v: number | string) => `calc(${v} * ${unit})`;
  // `--gallery-title-fit` (< 1 under 375 px, A13MobileGallery): the stage is cropped there, the words are not.
  // Centred on its axis whatever its length: the Spanish title is 3 % wider than the French one.
  const line = (top: number, { size, baseline }: { size: number; baseline: number }, x: number): CSSProperties => ({
    left: u(x),
    top: u(`(${baseline} - ${Math.round((baseline - top) * 10) / 10} * var(--gallery-title-fit, 1))`),
    fontSize: u(`${size} * var(--gallery-title-fit, 1)`),
  });
  // The Épure mock-ups set the title in a heavier cut of the same face.
  const face = composition.collection === "epure" ? avisNameSerif : offeringsMediumSerif;
  return (
    <header className={styles.header} style={{ zIndex }} data-gallery-title={composition.id}>
      <h2 className={`${styles.title} ${face.className}`} style={{ ...line(tops.title, t.title, t.x), letterSpacing: `${t.title.tracking}em`, color: ink.title }}>
        {title}
      </h2>
      {subtitle !== null ? (
        <p className={`${styles.subtitle} ${ebGaramondItalic.className}`} style={{ ...line(tops.subtitle, t.subtitle, t.subtitle.x ?? t.x), color: ink.subtitle }}>
          {subtitle}
        </p>
      ) : null}
    </header>
  );
}

/** Attributes and inks of a cultural stage, read by the shared style sheets. */
export function galleryIdentityProps(composition: GalleryComposition | null, format: "mobile" | "desktop") {
  if (!composition) return {};
  const ink = format === "desktop" ? composition.desktopInk : composition.ink;
  return {
    "data-gallery-identity": composition.collection,
    style: { "--gallery-ink": ink.title, "--gallery-text": ink.subtitle, "--gallery-ground": composition.ground } as CSSProperties,
  };
}
