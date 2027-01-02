"use client";

import { useId, useLayoutEffect, useRef, type CSSProperties } from "react";
import type { Language } from "@/config/languages";
import type { HeroContent, HeroCrop } from "@/types/hero";
import { DECOR_FINGERPRINTS } from "@/config/decor-fingerprints";
import {
  HERO_EPURE_BREAKPOINT_DESKTOP_PX,
  HERO_EPURE_DATES_GAP_MIN,
  HERO_EPURE_DATES_LETTER_SPACING_EM,
  HERO_EPURE_DESKTOP_SEPARATOR_BOTTOM_PX,
  HERO_EPURE_LAYOUT,
  HERO_EPURE_NAME_SAFEGUARD_MIN,
  HERO_EPURE_VERTICAL_BUDGET,
  epureNameScale,
  fitEpureNameScale,
  fitEpurePhraseScale,
  type HeroEpureFormat,
} from "@/config/hero-epure-tokens";
import type { HeroEpureComposition } from "@/config/hero-compositions";
import { SkinScope } from "@/components/memorial/SkinScope";
import { ebGaramondItalic, inter, playfairDisplay } from "@/components/builder/fonts";
import { formatHeroDate } from "@/lib/memorial/format-hero-date";
import { translate } from "@/lib/i18n/translate";
import {
  EPURE_DEFAULT_HERO_CROP,
  HERO_CROP_PROFILES,
  isHeroCropUnderfilled,
  resolveHeroCropGeometry,
} from "@/lib/memorial/hero-crop-geometry";
import { CulturalInscriptionLayer } from "./CulturalInscriptionLayer";
import { HeroPhotoUnavailable } from "./HeroPhotoUnavailable";
import { NO_DOWNLOAD_PIXEL } from "@/lib/memorial/decor/no-download-pixel";
import { unresolvedPhotoStyle, useHeroImageSize } from "./use-hero-image-size";
import styles from "./HeroEpure.module.css";
import composed from "./HeroEpure.composition.module.css";

export interface HeroEpureProps {
  hero: HeroContent;
  /** Same contract as `HeroIntemporel`: a resolved display URL only. The
   * optional crop is the local (guest) Épure crop; authenticated callers
   * use `hero.photo.cropsBySkin.epure`. */
  photo: { readUrl: string; crop?: HeroCrop | null } | null;
  language: Language;
  /** 13-B.01 — a cultural declination; absent = the universal Hero Épure. */
  composition?: HeroEpureComposition | null;
}

/** 13-L3 — the hidden format's decor is never downloaded: in each
 * format's <picture>, a first <source> matching the OTHER format's media
 * resolves to this inline transparent pixel instead of the real file.
 * COR-01 — the PNG is a last <source>, never the <img>'s own `src`: Firefox
 * falls back to that one, and downloads it, when the picture is unmounted. */
const HIDDEN_MEDIA: Record<HeroEpureFormat, string> = {
  mobile: `(min-width: ${HERO_EPURE_BREAKPOINT_DESKTOP_PX}px)`,
  desktop: `(max-width: ${HERO_EPURE_BREAKPOINT_DESKTOP_PX - 0.02}px)`,
};

const MIN_DATES_TRACKING = 0.06;
const MIN_SINGLE_LINE_DATES_SCALE = 0.88;

/** Preserve the master when it fits. Measure the actual localized text before
 * reducing tracking, then size. If needed, allow a break between whole dates. */
function fitDates(el: HTMLParagraphElement, nominalTracking: number): boolean {
  const width = el.getBoundingClientRect().width;
  if (width <= 0) return false;
  const range = document.createRange();
  range.selectNodeContents(el);
  const parts = Array.from(el.children);
  const measureLine = () => range.getBoundingClientRect().width;
  const measureLongestDate = () => Math.max(...parts.map((part) => part.getBoundingClientRect().width));
  const setTracking = (tracking: number) => el.style.setProperty("--epure-dates-spacing", `${tracking}em`);
  const setScale = (scale: number) => el.style.setProperty("--epure-dates-scale", String(scale));

  const scaleFor = (measure: () => number) => {
    el.style.removeProperty("--epure-dates-scale");
    setTracking(nominalTracking);
    const nominalWidth = measure();
    if (nominalWidth <= width) return 1;

    setTracking(MIN_DATES_TRACKING);
    const tightWidth = measure();
    if (tightWidth > width) return width / tightWidth;

    const fraction = (width - tightWidth) / (nominalWidth - tightWidth);
    setTracking(MIN_DATES_TRACKING + fraction * (nominalTracking - MIN_DATES_TRACKING));
    if (measure() > width) setTracking(MIN_DATES_TRACKING);
    return 1;
  };

  el.style.whiteSpace = "nowrap";
  const singleLineScale = scaleFor(measureLine);
  const wrap = parts.length > 1 && singleLineScale < MIN_SINGLE_LINE_DATES_SCALE;
  el.style.removeProperty("white-space");
  const scale = wrap ? scaleFor(measureLongestDate) : singleLineScale;
  if (scale < 1) setScale(scale);
  return wrap;
}

const ASSETS = {
  mobile: {
    paper: [DECOR_FINGERPRINTS.epureHeroMobilePaperAvif.src, DECOR_FINGERPRINTS.epureHeroMobilePaper.src],
    lineart: [DECOR_FINGERPRINTS.epureHeroMobileLineartAvif.src, DECOR_FINGERPRINTS.epureHeroMobileLineart.src],
    mask: DECOR_FINGERPRINTS.epureHeroMobilePhotoMask.src,
    separator: DECOR_FINGERPRINTS.epureHeroMobileSeparator.src,
  },
  desktop: {
    paper: [DECOR_FINGERPRINTS.epureHeroDesktopPaperAvif.src, DECOR_FINGERPRINTS.epureHeroDesktopPaper.src],
    lineart: [DECOR_FINGERPRINTS.epureHeroDesktopLineartAvif.src, DECOR_FINGERPRINTS.epureHeroDesktopLineart.src],
    mask: DECOR_FINGERPRINTS.epureHeroDesktopPhotoMask.src,
    separator: DECOR_FINGERPRINTS.epureHeroDesktopSeparator.src,
  },
} as const;

function datesLetterSpacing(composition: HeroEpureComposition | null, format: HeroEpureFormat): number {
  return composition?.[format].dates.letterSpacingEm ?? HERO_EPURE_DATES_LETTER_SPACING_EM[format];
}

function verticalBudget(composition: HeroEpureComposition | null, format: HeroEpureFormat) {
  return composition?.[format].verticalBudget ?? HERO_EPURE_VERTICAL_BUDGET[format];
}

/** A composition's lengths (canvas pixels) and type, for the one generic
 * style sheet every Épure composition shares. */
function compositionVars(composition: HeroEpureComposition, format: HeroEpureFormat) {
  const f = composition[format];
  return {
    "--hc-ink": composition.ink,
    "--hc-name-font": composition.fonts.name,
    "--hc-dates-font": composition.fonts.dates,
    "--hc-phrase-font": composition.fonts.phrase,
    "--hc-text-left": f.text.left,
    "--hc-text-width": f.text.width,
    "--hc-text-top": f.text.top,
    "--hc-name-size": f.nameSize,
    "--hc-dates-size": f.dates.size,
    "--hc-dates-gap": f.dates.marginTop,
    "--hc-sep-width": f.separator.width,
    "--hc-sep-height": f.separator.height,
    "--hc-sep-gap": f.separator.marginTop,
    "--hc-phrase-size": f.phrase.size,
    "--hc-phrase-gap": f.phrase.marginTop,
  };
}

/**
 * 13-L2 — Hero Épure, Light only (Épure V1 has no Dark), from the Studio's
 * V1.1 FINAL resources (contrats géométriques et typographiques Mobile Light
 * 941 × 1672 / Desktop Light 1672 × 941, breakpoint 960 px):
 *
 *   z0 paper · z1 the family's photo through the master's luminance mask ·
 *   z2 Line Art (over photo AND paper) · z3 separator SVG · z4 HTML text.
 *
 * One crop, two formats (E2H): the photo is resolved once in the mobile
 * field's ratio (941:1040) and Desktop shows the top of that same field at
 * the Desktop field's width (995 px) — no second crop. Below the cover zoom
 * (Épure floor 0,86) the photo stays at the top and its free bottom edge
 * fades into the paper.
 *
 * Text: Playfair Display 500 (name), Inter 400 (dates), EB Garamond italic
 * (phrase), ink #012126, heart #D3583B (in the separator SVG). Mobile grows
 * down from the name; Desktop grows up from the phrase's last baseline.
 *
 * 13-B.01 — a `composition` replaces the decor, the photo field, the text
 * boxes, the ink and the type, and adds its inscription layer; the crop, the
 * layer order, the fitting engines and the accessible text stay these.
 */
export function HeroEpure({ hero, photo, language, composition = null }: HeroEpureProps) {
  const { imageSize, photoFailed, photoImageProps } = useHeroImageSize();
  const maskBaseId = `hero-epure-photo-mask-${useId().replace(/:/g, "")}`;
  const crop = photo?.crop ?? hero.photo?.cropsBySkin?.epure ?? EPURE_DEFAULT_HERO_CROP;
  const geometry = resolveHeroCropGeometry(imageSize, crop, HERO_CROP_PROFILES.epure);
  const underfilled = isHeroCropUnderfilled(geometry);
  const birth = hero.birth ? formatHeroDate(hero.birth, language) : null;
  const death = hero.death ? formatHeroDate(hero.death, language) : null;
  const dates = birth && death ? `${birth} – ${death}` : birth ?? death;
  const name = hero.displayName ?? "";
  const nameScale = epureNameScale(name);
  const phrase = hero.shortPhrase !== null && hero.shortPhrase !== "" ? hero.shortPhrase : null;
  const nameRefs = useRef<Record<HeroEpureFormat, HTMLParagraphElement | null>>({ mobile: null, desktop: null });
  const datesRefs = useRef<Record<HeroEpureFormat, HTMLParagraphElement | null>>({ mobile: null, desktop: null });

  // Measure with the real fonts on the visible canvas. Lengths are
  // proportional to the canvas width within each format, so refit when
  // the content, the breakpoint or the loaded fonts change.
  useLayoutEffect(() => {
    let disposed = false;
    const fit = () => {
      if (disposed) return;
      for (const format of ["mobile", "desktop"] as const) {
        const el = nameRefs.current[format];
        if (el === null) continue;
        el.style.removeProperty("--epure-name-scale");
        if (el.getClientRects().length === 0) continue;
        const measure = (scale: number) => {
          el.style.setProperty("--epure-name-scale", String(scale));
          const fontPx = parseFloat(getComputedStyle(el).fontSize);
          const height = el.getBoundingClientRect().height;
          return fontPx > 0 && height > 0 ? Math.max(1, Math.round(height / (fontPx * 0.95))) : 1;
        };
        const fitted = fitEpureNameScale(measure, composition?.nameLimits);
        el.style.setProperty("--epure-name-scale", String(fitted.scale));
        el.parentElement?.style.removeProperty("--epure-dates-gap-scale");
        const datesEl = datesRefs.current[format];
        const wrappedDates = datesEl !== null && fitDates(datesEl, datesLetterSpacing(composition, format));
        fitPhrase(format, el);
        if (wrappedDates) fitDateGaps(format, el, datesEl, fitted.scale);
      }
    };
    // 13-L3 — vertical budget, once the name rules are exhausted: the
    // phrase shrinks (0,85, then the no-clipping safeguard). Measured on
    // the text block, in the canvas's own pixels.
    const fitPhrase = (format: HeroEpureFormat, nameEl: HTMLParagraphElement) => {
      const text = nameEl.parentElement;
      const canvasEl = text?.parentElement;
      if (!text || !canvasEl) return;
      text.style.removeProperty("--epure-phrase-scale");
      if (text.querySelector("[data-hero-epure-phrase]") === null) return;
      const budget = verticalBudget(composition, format);
      const unit = canvasEl.getBoundingClientRect().width / HERO_EPURE_LAYOUT[format].canvasPx[0];
      if (!(unit > 0)) return;
      const overshootAt = (scale: number, limit: "budget" | "canvas") => {
        text.style.setProperty("--epure-phrase-scale", String(scale));
        const box = text.getBoundingClientRect();
        const top = canvasEl.getBoundingClientRect().top;
        const edge = limit === "budget" ? budget.budgetPx : budget.canvasLimitPx;
        return budget.edge === "bottom" ? (box.bottom - top) / unit - edge : edge - (box.top - top) / unit;
      };
      const fitted = fitEpurePhraseScale(overshootAt);
      text.style.setProperty("--epure-phrase-scale", String(fitted.scale));
      text.dataset.heroEpurePhraseScale = String(fitted.scale);
    };
    // Keep an extra date line inside the canvas when the existing phrase
    // safeguard has used up the vertical budget: the date gaps yield first,
    // never below `HERO_EPURE_DATES_GAP_MIN` (L7-F R03 — at 0 the dates
    // printed over the heart); then the name gives the missing room.
    const fitDateGaps = (format: HeroEpureFormat, nameEl: HTMLParagraphElement, datesEl: HTMLParagraphElement, nameScale: number) => {
      const text = datesEl.parentElement;
      const canvasEl = text?.parentElement;
      const separator = datesEl.nextElementSibling;
      if (!text || !canvasEl || !separator) return;
      const overflowNow = () => {
        const block = text.getBoundingClientRect();
        const canvas = canvasEl.getBoundingClientRect();
        return verticalBudget(composition, format).edge === "bottom" ? block.bottom - canvas.bottom : canvas.top - block.top;
      };
      const overflow = overflowNow();
      if (overflow <= 0) return;
      const gaps = parseFloat(getComputedStyle(datesEl).marginTop) + parseFloat(getComputedStyle(separator).marginTop);
      if (gaps > 0) text.style.setProperty("--epure-dates-gap-scale", String(Math.max(HERO_EPURE_DATES_GAP_MIN, 1 - overflow / gaps)));
      const safeguardMin = composition?.nameLimits.safeguardMin ?? HERO_EPURE_NAME_SAFEGUARD_MIN;
      for (let scale = nameScale; overflowNow() > 0 && scale > safeguardMin; ) {
        scale = Math.max(safeguardMin, Math.round((scale - 0.01) * 100) / 100);
        nameEl.style.setProperty("--epure-name-scale", String(scale));
      }
    };
    fit();
    const media = typeof window.matchMedia === "function" ? window.matchMedia(`(min-width: ${HERO_EPURE_BREAKPOINT_DESKTOP_PX}px)`) : null;
    media?.addEventListener?.("change", fit);
    void document.fonts?.ready.then(fit);
    return () => {
      disposed = true;
      media?.removeEventListener?.("change", fit);
    };
  }, [name, phrase, birth, death, composition]);

  const assets = composition === null ? ASSETS : { mobile: composition.mobile.assets, desktop: composition.desktop.assets };

  const photoLayer = (format: HeroEpureFormat) => {
    if (photo === null) return null;
    const layout = HERO_EPURE_LAYOUT[format];
    const [w, h] = layout.canvasPx;
    const [fx, fy, fw, fh] = composition?.[format].photoFieldPx ?? layout.photoFieldPx;
    const maskId = `${maskBaseId}-${format}`;
    const feather = underfilled
      ? `linear-gradient(to bottom, #000 ${geometry.heightPercent * 0.82}%, transparent ${geometry.heightPercent}%)`
      : undefined;
    return (
      <svg className={styles.layer} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" focusable="false" aria-hidden="true" data-hero-epure-layer="photo">
        <defs>
          <mask id={maskId} x="0" y="0" width={w} height={h} maskUnits="userSpaceOnUse" style={{ maskType: "luminance" }}>
            <image href={assets[format].mask} x="0" y="0" width={w} height={h} preserveAspectRatio="none" />
          </mask>
        </defs>
        <g mask={`url(#${maskId})`}>
          <foreignObject x={fx} y={fy} width={fw} height={fh}>
            <div className={styles.photoField} style={feather ? { WebkitMaskImage: feather, maskImage: feather } : undefined}>
              {/* A signed URL or an owned blob: URL — never optimized, never persisted. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photo.readUrl}
                alt=""
                className={styles.photoImage}
                draggable={false}
                {...photoImageProps}
                style={{
                  left: `${geometry.leftPercent}%`,
                  top: `${geometry.topPercent}%`,
                  width: `${geometry.widthPercent}%`,
                  height: `${geometry.heightPercent}%`,
                  ...unresolvedPhotoStyle(imageSize, crop),
                }}
              />
              {photoFailed && <HeroPhotoUnavailable language={language} className={styles.photoUnavailable} />}
            </div>
          </foreignObject>
        </g>
      </svg>
    );
  };

  const canvas = (format: HeroEpureFormat) => {
    const layout = HERO_EPURE_LAYOUT[format];
    const vars = {
      "--epure-canvas-w": layout.canvasPx[0],
      "--epure-name-scale": nameScale,
      "--epure-dates-spacing": `${datesLetterSpacing(composition, format)}em`,
      "--epure-separator-bottom": layout.canvasPx[1] - HERO_EPURE_DESKTOP_SEPARATOR_BOTTOM_PX,
      ...(composition === null ? {} : compositionVars(composition, format)),
    } as CSSProperties;
    return (
      <div className={`${styles.canvas} ${format === "mobile" ? styles.canvasMobile : styles.canvasDesktop}${composition === null ? "" : ` ${composed.composed}`}`} style={vars} data-hero-epure-format={format}>
        <picture className={styles.layer}>
          <source media={HIDDEN_MEDIA[format]} srcSet={NO_DOWNLOAD_PIXEL} />
          <source srcSet={assets[format].paper[0]} type="image/avif" />
          <source srcSet={assets[format].paper[1]} />
          <img src={NO_DOWNLOAD_PIXEL} alt="" className={styles.fill} draggable={false} />
        </picture>
        {photoLayer(format)}
        <picture className={styles.layer}>
          <source media={HIDDEN_MEDIA[format]} srcSet={NO_DOWNLOAD_PIXEL} />
          <source srcSet={assets[format].lineart[0]} type="image/avif" />
          <source srcSet={assets[format].lineart[1]} />
          <img src={NO_DOWNLOAD_PIXEL} alt="" className={styles.fill} draggable={false} />
        </picture>
        {composition !== null && composition.inscription !== null && (
          <CulturalInscriptionLayer inscription={composition.inscription} ink={composition.inscriptionInk} box={composition[format].inscriptionBox} />
        )}
        <div className={composition === null ? styles.text : `${styles.text} ${composed.text}`} data-hero-epure-phrase-present={phrase !== null ? "true" : "false"} aria-hidden="true">
          <p
            className={composition === null ? styles.name : `${styles.name} ${composed.name}`}
            ref={(el) => {
              nameRefs.current[format] = el;
            }}
          >
            {name}
          </p>
          {dates !== null && (
            <p className={composition === null ? styles.dates : `${styles.dates} ${composed.dates}`} ref={(el) => { datesRefs.current[format] = el; }} data-hero-epure-dates="">
              <span className={styles.datePart}>{birth && death ? `${birth} –` : dates}</span>
              {birth && death && <> <span className={styles.datePart}>{death}</span></>}
            </p>
          )}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={assets[format].separator} alt="" className={composition === null ? styles.separator : `${styles.separator} ${composed.separator}`} draggable={false} />
          {phrase !== null && (
            <p className={composition === null ? styles.phrase : `${styles.phrase} ${composed.phrase}`} data-hero-epure-phrase="">
              {phrase}
            </p>
          )}
        </div>
      </div>
    );
  };

  return (
    <SkinScope skin="epure" skinVariant="light">
      <section
        className={`${styles.hero} ${playfairDisplay.variable} ${inter.variable} ${ebGaramondItalic.variable}`}
        aria-label={name !== "" ? name : translate(language, "hero.photoAlt")}
        data-hero-renderer="epure"
        data-hero-composition={composition?.id}
      >
        {photo !== null && <span className={styles.srOnly} role="img" aria-label={translate(language, "hero.photoAlt")} />}
        {/* 13-L3 — QG D3: the Hero's name is the Memorial's only <h1>. The
            two drawn compositions are presentation only (aria-hidden); the
            accessible text is given once, whatever the format shown. */}
        <div className={styles.srOnly}>
          <h1>{name}</h1>
          {dates !== null && <p>{dates}</p>}
          {phrase !== null && <p>{phrase}</p>}
        </div>
        {canvas("mobile")}
        {canvas("desktop")}
      </section>
    </SkinScope>
  );
}
