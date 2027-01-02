import type { CSSProperties } from "react";
import type { A13Slot } from "@/config/gallery-a13-desktop-manifest";
import {
  A13_MOBILE_BACKGROUND,
  A13_MOBILE_BOTTOM_CONTINUATION,
  A13_MOBILE_CANVAS,
  A13_MOBILE_CTA,
  A13_MOBILE_LAYER_Z,
  A13_MOBILE_SEPARATOR_ART,
  A13_MOBILE_TITLE_BLOCK,
  resolveByViewport,
  type A13MobileRect,
} from "@/config/gallery-a13-mobile-manifest";
import type { Language } from "@/config/languages";
import type { A13Theme } from "@/config/gallery-a13-dark-material";
import { A13_MOBILE_DARK_BACKGROUND, A13_MOBILE_DARK_BOTTOM_CONTINUATION, A13_MOBILE_DARK_SEPARATOR_ART } from "@/config/gallery-a13-mobile-dark-material";
import type { PolaroidLayout } from "@/lib/memorial/gallery/dynamic-polaroid-layout";
import type { CaptionLayout } from "@/lib/memorial/gallery/caption-layout";
import { translateWith } from "@/lib/i18n/translate";
import { ebGaramond, ebGaramondItalic, laBelleAurore } from "@/components/builder/fonts";
import { DynamicPolaroid } from "./DynamicPolaroid";
import type { PolaroidPhotoVariant } from "./PolaroidPhoto";
import styles from "./A13MobileGalleryScene.module.css";
import { GALLERY_EPURE_BACKGROUNDS, GALLERY_EPURE_MOBILE_BOTTOM_CONTINUATION, GALLERY_EPURE_MOBILE_SEPARATOR_ART } from "@/config/gallery-epure-v1";
import { DecorPicture } from "@/components/memorial/decor/DecorPicture";
import { a13CollectionAttr, useA13Collection, useGalleryComposition } from "./a13-collection";
import { GalleryGround } from "./cultural/GalleryGround";
import { galleryIdentityProps, GalleryTitle } from "./cultural/GalleryTitle";

/**
 * A13 Gallery — MOBILE LIGHT scene (Handoff V1.7): the ONE common
 * photo-free Mobile background + the state's prints (the SHARED
 * `DynamicPolaroid`) + the runtime title block + the Signature 7+ CTA.
 * Nothing else: no foreground, no botanical layer, no baked text. The
 * decor never passes in front of a print (the background is layer 0).
 *
 * - Stage: 941 source px wide (`--k`), `stageHeight` high (the state's
 *   `stageHeightSource`; 7+: resolved after its CTA). The background keeps
 *   its 941 × 1672 raster at the top, unstretched, never repeated; any
 *   height below it is the bottom continuation (V1.7: neutral paper
 *   #F4DFCB, the shared Light paper texture at 0.18, and a 20 CSS px fade
 *   from transparent to that colour over the raster's last 20 px).
 * - Prints: received already solved in the GROUP frame
 *   (`runMobileGallery`); ONE container translates the whole group by the
 *   state's `translateY` — no slot is ever moved on its own.
 * - Title block (stage frame, CSS px per viewport from
 *   `A13_MOBILE_TITLE_BLOCK`): a centred stack from y = 0 — separator
 *   (runtime inline SVG: two short rules + the shared leaf sprig,
 *   `aria-hidden`), gap, title (one line), gap, subtitle; the header box
 *   IS the protected block. Inert for the pointer.
 * - CTA (7+): the box resolved after the photo group (`runMobileGallery`),
 *   stage frame, a real button.
 * - Theme (A13 Mobile Gallery Dark): MATERIAL ONLY, applied after the
 *   runtime. Dark swaps the background source for the Dark asset (same
 *   `<img>`, same box), the separator art for the shared Dark sprig and
 *   rule ink (same SVG box and parts), and marks the stage
 *   `data-a13-theme="dark"`, which the Dark stylesheet rules key on (inks,
 *   CTA states, focus, bottom continuation); prints get the shared
 *   `DynamicPolaroid` Dark material. Every geometry style is computed by
 *   the same code for both themes; Light (default) renders exactly as
 *   before.
 * - Responsive Bridge V1 (Tablet vertical, 431–1023): the runtime is
 *   resolved at its 430 frame (`stageWidth` 430) and this stage is the
 *   real container width W. Source-px lengths already follow W (`--k`);
 *   the lengths attached in CSS px — title block, separator, title and
 *   subtitle type, CTA type, the continuation seam — are the 430 values
 *   × `remap` (W / 430: inline here; in the sheet, the Tablet rules keyed
 *   on `data-a13-remap`). `remap` 1 (default, Mobile CLOSED) renders
 *   exactly as before.
 */

export interface A13MobileSceneEntry {
  slot: A13Slot;
  layout: PolaroidLayout;
  src: string;
  alt: string;
  caption: CaptionLayout | null;
  /** 10-B3-B — album variant, used only where its native definition suffices. */
  variant?: PolaroidPhotoVariant | null;
}

export interface A13MobileSceneCta {
  label: string;
  lang: Language;
  onActivate?: () => void;
  /** Resolved box, STAGE frame, source px. */
  box: A13MobileRect;
}

type Pts = { x: number; y: number }[];

/** QA overlay (pilot only), source px. Group-frame items are drawn inside the translated group. */
export interface A13MobileSceneQa {
  territories: { slotId: string; rect: A13MobileRect }[];
  witnesses: { slotId: string; polygon: Pts }[];
  centers: { slotId: string; center: { x: number; y: number }; pivotCenter: { x: number; y: number } }[];
  hitSquares: { slotId: string; side: number; center: { x: number; y: number } }[];
  safeZones: { slotId: string; polygon: Pts }[];
  /** Stage frame. */
  titleBlock: A13MobileRect | null;
  ctaSafeBox: A13MobileRect | null;
}

type Activation = { onActivate?: (slotId: string) => void; language: Language } | { onActivate?: undefined; language?: Language };

export type A13MobileGallerySceneProps = {
  entries: A13MobileSceneEntry[];
  title: string;
  subtitle: string;
  /** Stage width in CSS px (375–430): the title block's per-viewport values. */
  stageWidth: number;
  /** Stage height, source px (default: the background's 1672). */
  stageHeight?: number;
  /** The state's ONE group translation, source px (default 0). */
  translateY?: number;
  /** Diagnostic attribute only. */
  stateId?: string;
  cta?: A13MobileSceneCta | null;
  /** Caption size in source px (per viewport), passed to every print. */
  captionFontSizePx?: number;
  qa?: A13MobileSceneQa | null;
  /** Material theme (default Light). Never an input of the geometry. */
  theme?: A13Theme;
  /**
   * Responsive Bridge V1: CSS px of this stage per CSS px of the `stageWidth`
   * frame (Tablet: W / 430). Default 1 — Mobile CLOSED, unchanged.
   */
  remap?: number;
} & Activation;

const k = (v: number) => `calc(${v} * var(--k))`;
const box = (r: A13MobileRect) => ({ left: k(r.x), top: k(r.y), width: k(r.width), height: k(r.height) });
const pts = (p: Pts) => p.map((q) => `${q.x},${q.y}`).join(" ");

/** 13-L5-E — marge minimale sous le CTA 7+ (rayon de carte Mobile 26 + 24 px CSS, rapport 13-C09 §5). */
export const A13_MOBILE_CTA_BAND_THRESHOLD_CSS = 50;
/** Sub-pixel allowance so the measured margin never rounds below the threshold. */
const A13_MOBILE_CTA_BAND_ALLOWANCE_CSS = 2;

type SeparatorArt = typeof A13_MOBILE_SEPARATOR_ART | typeof A13_MOBILE_DARK_SEPARATOR_ART | typeof GALLERY_EPURE_MOBILE_SEPARATOR_ART;

/** Runtime separator: two short rules + the shared leaf sprig (contract parts, CSS px of the `stageWidth` frame, drawn × `remap`). */
function Separator({ width, height, art, remap }: { width: number; height: number; art: SeparatorArt; remap: number }) {
  const p = A13_MOBILE_TITLE_BLOCK.separator.partsPercent;
  const t = A13_MOBILE_TITLE_BLOCK.separator.ruleThicknessCss;
  const rule = Math.round((height - t) / 2);
  const x = (pc: number) => (pc * width) / 100;
  return (
    <svg className={styles.separator} width={width * remap} height={height * remap} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" data-a13-separator="" focusable="false">
      <rect x={0} y={rule} width={x(p.leftRule)} height={t} fill={art.ruleColor} />
      <svg
        x={x(p.leftRule + p.leftGap)}
        y={0}
        width={x(p.sprig)}
        height={height}
        viewBox={`${art.sprigViewBox.x} ${art.sprigViewBox.y} ${art.sprigViewBox.width} ${art.sprigViewBox.height}`}
        preserveAspectRatio="xMidYMid meet"
      >
        <image href={art.sprigSrc} width={art.sprigFile.width} height={art.sprigFile.height} />
      </svg>
      <rect x={width - x(p.rightRule)} y={rule} width={x(p.rightRule)} height={t} fill={art.ruleColor} />
    </svg>
  );
}

export function A13MobileGalleryScene({
  entries,
  title,
  subtitle,
  stageWidth,
  stageHeight = A13_MOBILE_CANVAS.height,
  translateY = 0,
  stateId,
  cta = null,
  captionFontSizePx,
  qa = null,
  theme = "light",
  remap = 1,
  onActivate,
  language,
}: A13MobileGallerySceneProps) {
  const dark = theme === "dark";
  // 13-L5 — Épure : matière seulement (fond, séparateur, continuation, encres), géométrie Light inchangée.
  const epure = useA13Collection() === "epure" && !dark;
  // 13-B.08 — a cultural identity: its own decor and title, the same scene.
  const composition = useGalleryComposition();
  const identity = galleryIdentityProps(composition, "mobile");
  const tb = A13_MOBILE_TITLE_BLOCK;
  /** A per-viewport CSS-px token of the `stageWidth` frame, on this stage. */
  const v = (t: Parameters<typeof resolveByViewport>[0]) => resolveByViewport(t, stageWidth) * remap;
  const extension = Math.round((stageHeight - A13_MOBILE_BACKGROUND.height) * 1e6) / 1e6;
  const titleBlock: CSSProperties = { top: `${tb.topCss * remap}px`, width: `${v(tb.protectedBlockWidthCss)}px`, height: `${v(tb.protectedBlockBottomCss)}px`, zIndex: A13_MOBILE_LAYER_Z.runtimeTitle };
  const bridged = remap !== 1 ? { style: { "--a13-remap": remap } as CSSProperties, "data-a13-remap": remap } : {};
  return (
    <div className={`${styles.stage} ${laBelleAurore.variable}`} data-testid="a13-mobile-scene" data-state={stateId} data-profile="mobile" {...(dark ? { "data-a13-theme": "dark" } : {})} {...(epure ? a13CollectionAttr("epure") : {})} {...identity} {...bridged} {...(identity.style && remap !== 1 ? { style: { ...identity.style, ...bridged.style } } : {})}>
      {composition ? <GalleryGround composition={composition} format="mobile" extended={extension > 0.5} /> : null}
      <div className={styles.canvas} style={{ aspectRatio: `${A13_MOBILE_CANVAS.width} / ${stageHeight}` }} data-a13-mobile-canvas="" data-stage-height={stageHeight}>
        {composition ? null : (
        <DecorPicture
          src={dark ? A13_MOBILE_DARK_BACKGROUND.src : epure ? GALLERY_EPURE_BACKGROUNDS.mobile.src : A13_MOBILE_BACKGROUND.src}
          alt=""
          aria-hidden="true"
          className={styles.background}
          loading="lazy"
          style={{ zIndex: A13_MOBILE_LAYER_Z.background }}
          draggable={false}
          width={A13_MOBILE_BACKGROUND.width}
          height={A13_MOBILE_BACKGROUND.height}
        />
        )}
        {extension > 0 && !composition ? (
          <div
            className={styles.extension}
            style={{ top: k(A13_MOBILE_BACKGROUND.height), height: k(extension), zIndex: A13_MOBILE_LAYER_Z.background }}
            aria-hidden="true"
            data-testid="stage-extension"
            data-continuation={dark ? A13_MOBILE_DARK_BOTTOM_CONTINUATION.baseColor : epure ? GALLERY_EPURE_MOBILE_BOTTOM_CONTINUATION.baseColor : A13_MOBILE_BOTTOM_CONTINUATION.baseColor}
          />
        ) : null}
        <div className={styles.group} style={{ transform: `translateY(${k(translateY)})` }} data-testid="print-group" data-translate-y={translateY}>
          {entries.map(({ slot, layout, src, alt, caption, variant }, i) => (
            <DynamicPolaroid
              key={slot.slotId}
              slot={slot}
              layout={layout}
              src={src}
              alt={alt}
              variant={variant}
              caption={caption}
              captionFontSizePx={captionFontSizePx}
              {...(dark ? { theme } : {})}
              {...(onActivate && language
                ? {
                    onActivate: () => onActivate(slot.slotId),
                    // Caption when present (family content, as is), otherwise the product position label.
                    activateLabel: caption?.lines.length ? caption.lines.map((l) => l.text).join(" ") : translateWith(language, "memory.position", { index: i + 1, total: entries.length }),
                  }
                : {})}
            />
          ))}
        </div>
        {composition ? <GalleryTitle composition={composition} format="mobile" title={title} subtitle={subtitle} zIndex={A13_MOBILE_LAYER_Z.runtimeTitle} /> : (
        <header className={styles.titleBlock} style={titleBlock} data-testid="title-block">
          <Separator width={resolveByViewport(tb.separator.widthCss, stageWidth)} height={resolveByViewport(tb.separator.heightCss, stageWidth)} remap={remap} art={dark ? A13_MOBILE_DARK_SEPARATOR_ART : epure ? GALLERY_EPURE_MOBILE_SEPARATOR_ART : A13_MOBILE_SEPARATOR_ART} />
          <h2
            className={`${styles.title} ${ebGaramond.className}`}
            style={{ marginTop: `${v(tb.separatorToTitleGapCss)}px`, fontSize: `${v(tb.title.fontSizeCss)}px`, maxWidth: `${v(tb.title.maxWidthCss)}px` }}
          >
            {title}
          </h2>
          <p className={`${styles.subtitle} ${ebGaramondItalic.className}`} style={{ marginTop: `${v(tb.titleToSubtitleGapCss)}px` }}>
            {subtitle}
          </p>
        </header>
        )}
        {cta ? (
          <button
            type="button"
            className={`${styles.cta} ${ebGaramondItalic.className}`}
            lang={cta.lang}
            data-testid="cta-7plus"
            style={{ ...box(cta.box), zIndex: A13_MOBILE_CTA.zIndex }}
            onClick={cta.onActivate}
          >
            <span className={styles.ctaLabel} data-testid="cta-7plus-label">
              {cta.label}
            </span>
          </button>
        ) : null}
        {qa ? (
          <svg className={styles.qaLayer} style={{ zIndex: 990 }} viewBox={`0 0 ${A13_MOBILE_CANVAS.width} ${stageHeight}`} aria-hidden="true" data-testid="qa-mobile">
            {qa.titleBlock ? <rect className={styles.qaBlock} x={qa.titleBlock.x} y={qa.titleBlock.y} width={qa.titleBlock.width} height={qa.titleBlock.height} data-testid="qa-title-block" /> : null}
            <g transform={`translate(0 ${translateY})`}>
              {qa.territories.map(({ slotId, rect }) => (
                <rect key={`t-${slotId}`} className={styles.qaTerritory} x={rect.x} y={rect.y} width={rect.width} height={rect.height} />
              ))}
              {qa.witnesses.map(({ slotId, polygon }) => (
                <polygon key={`w-${slotId}`} className={styles.qaWitness} points={pts(polygon)} />
              ))}
              {qa.safeZones.map(({ slotId, polygon }) => (
                <polygon key={`s-${slotId}`} className={styles.qaSafeZone} points={pts(polygon)} />
              ))}
              {qa.hitSquares.map(({ slotId, side, center }) =>
                side > 0 ? <rect key={`h-${slotId}`} className={styles.qaHit} x={center.x - side / 2} y={center.y - side / 2} width={side} height={side} /> : null,
              )}
              {qa.centers.map(({ slotId, center, pivotCenter }) => (
                <g key={`c-${slotId}`}>
                  <circle className={styles.qaPivotCenter} cx={pivotCenter.x} cy={pivotCenter.y} r={7} />
                  <circle className={styles.qaCenter} cx={center.x} cy={center.y} r={6} />
                  <text className={styles.qaLabel} x={center.x + 10} y={center.y - 10}>
                    {slotId}
                  </text>
                </g>
              ))}
            </g>
            {qa.ctaSafeBox ? <rect className={styles.qaSafe} x={qa.ctaSafeBox.x} y={qa.ctaSafeBox.y} width={qa.ctaSafeBox.width} height={qa.ctaSafeBox.height} /> : null}
          </svg>
        ) : null}
      </div>
      {/*
        13-L5-E — bande de sécurité basse (C09 §5) : sous la scène 7+, dans la
        matière de la continuation, elle porte la marge sous le BOUTON à 50 px
        CSS (rayon de carte + 24) : la carte suivante de l'empilement ne le
        recouvre jamais. Hors scène : la géométrie, la respiration du moteur
        et ses empreintes ne bougent pas.
      */}
      {cta ? (
        <div
          className={styles.ctaBand}
          aria-hidden="true"
          data-a13-cta-band=""
          style={
            {
              // max(0, 50 px − marge réelle sous le bouton) : la marge est lue sur la géométrie du moteur (source px × 100cqw / 941).
              height: `max(0px, calc(${A13_MOBILE_CTA_BAND_THRESHOLD_CSS + A13_MOBILE_CTA_BAND_ALLOWANCE_CSS}px${remap !== 1 ? " * var(--a13-remap)" : ""} - ${Math.round((stageHeight - cta.box.y - cta.box.height) * 1000) / 1000} * 100cqw / ${A13_MOBILE_CANVAS.width}))`,
              "--a13-cta-band": dark ? A13_MOBILE_DARK_BOTTOM_CONTINUATION.baseColor : epure ? GALLERY_EPURE_MOBILE_BOTTOM_CONTINUATION.baseColor : A13_MOBILE_BOTTOM_CONTINUATION.baseColor,
            } as CSSProperties
          }
        />
      ) : null}
    </div>
  );
}
