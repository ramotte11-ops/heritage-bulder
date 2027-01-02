"use client";

import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import type { HeroContent, HeroCrop } from "@/types/hero";
import type { HeroIntemporelComposition, HeroNameTerritory, HeroProjectedPhoto } from "@/config/hero-compositions";
import { translate } from "@/lib/i18n/translate";
import { formatHeroDateRange } from "@/lib/memorial/format-hero-date";
import {
  NEUTRAL_HERO_CROP,
  HERO_CROP_PROFILES,
  isHeroCropUnderfilled,
  resolveHeroCropGeometry,
} from "@/lib/memorial/hero-crop-geometry";
import { SkinScope } from "@/components/memorial/SkinScope";
import {
  HERO_INTEMPOREL_BREAKPOINT_DESKTOP_PX,
  HERO_INTEMPOREL_DESKTOP_DARK_PHOTO_RUNTIME,
  HERO_INTEMPOREL_DESKTOP_LIGHT_PHOTO_RUNTIME,
  HERO_INTEMPOREL_DESKTOP_SEAL,
  HERO_INTEMPOREL_MOBILE_DARK_PHOTO_RUNTIME,
  HERO_INTEMPOREL_MOBILE_DARK_NAME_TERRITORY,
  HERO_INTEMPOREL_MOBILE_LIGHT_PHOTO_RUNTIME,
  HERO_INTEMPOREL_MOBILE_SEPARATOR_GEOMETRY,
  HERO_INTEMPOREL_MOBILE_TEXT_CONTRACT,
  HERO_INTEMPOREL_RUNTIME_MASTER_SPECS,
  HERO_INTEMPOREL_TYPOGRAPHY,
  HERO_INTEMPOREL_POLAROID_MARGIN_COLOR,
  fitHeroIntemporelDesktopBlock,
  type HeroRuntimeMasterSpec,
} from "@/config/hero-intemporel-tokens";
import {
  heroDesktopDarkPhotoClipPoints,
  heroDesktopDarkPhotoCssTransform,
} from "@/lib/memorial/hero-desktop-dark-photo-runtime";
import {
  heroDesktopLightPhotoClipPoints,
  heroDesktopLightPhotoCssTransform,
} from "@/lib/memorial/hero-desktop-light-photo-runtime";
import { heroMobileDarkPhotoCssTransform } from "@/lib/memorial/hero-mobile-dark-photo-runtime";
import { heroMobileLightPhotoCssTransform } from "@/lib/memorial/hero-mobile-light-photo-runtime";
import { cormorantGaramond, laBelleAurore } from "@/components/builder/fonts";
import { decorDerivative } from "@/lib/memorial/decor/decor-layers";
import { CulturalInscriptionLayer } from "./CulturalInscriptionLayer";
import { HeroPhotoUnavailable } from "./HeroPhotoUnavailable";
import { NO_DOWNLOAD_PIXEL } from "@/lib/memorial/decor/no-download-pixel";
import { unresolvedPhotoStyle, useHeroImageSize } from "./use-hero-image-size";
import styles from "./HeroIntemporel.module.css";
import composed from "./HeroIntemporel.composition.module.css";

/**
 * Mission 035 v4 (Studio V3 FINAL runtime masters) — the real Hero
 * Intemporel renderer.
 *
 * ## What changed from v3 (the QG micro-audit pass) to v4 (this pass)
 *
 * The Studio's new masters (`HERITAGE_HERO_RUNTIME_MASTERS_V3_FINAL.zip`)
 * carry NO raster text and NO raster UI at all
 * (`contains_raster_text_or_ui: false` on every one), and — the
 * significant simplification — every photo window is now a plain,
 * AXIS-ALIGNED rectangle (`config/hero-intemporel-tokens.ts`'s
 * `photoWindowPx`; no rotation field exists anywhere in the new
 * manifest). v3's entire `photoMask()`/`clip-path`/bounding-box
 * machinery existed ONLY to fit a family photo into a ROTATED window
 * without rotating the photo's own pixels — with no rotation left to
 * counteract, that legacy mechanism is gone. The four later QG-validated
 * Photo Runtimes deliberately add their own exact projective matrices:
 * one mask-backed Mobile Light plane, one alpha-overlay Mobile Dark
 * plane, and two explicitly clipped Desktop planes. None approximates
 * the contract with a CSS rotation.
 *
 * The doctrine otherwise carries forward unchanged: this component
 * renders exactly the Studio's own master PNG (one per skin_variant ×
 * breakpoint), the family photo (positioned into the master's own
 * transparent photo window), and the family's text (name, dates,
 * shortPhrase — positioned into the master's own text
 * zone). No paper, botanical, postcard, seal, paperclip, frame, texture
 * or shadow is drawn by this component — all of it is pixels inside the
 * master.
 *
 * ## Photo placement (mission section 4)
 *
 * Outside the four contracted Photo Runtime territories,
 * `photoWindowPx` (`{x, y, width, height}`, in the master's own pixel
 * space) remains one axis-aligned, absolutely-positioned box —
 * left/top/width/height as a percentage of the master canvas, exactly
 * like the text zone below it, no different mechanism. Inside it,
 * Mission 034's own `resolveHeroCropGeometry` runs completely
 * unchanged: the window's 4:5 ratio IS the crop engine's own fixed
 * ratio, so nothing new is computed, and there is still no second crop
 * engine anywhere in this codebase. T07 and T08 render the identical
 * geometry for the identical `HeroCrop` — the crop the family confirmed
 * at T07 is exactly what they see at T08. Each contracted runtime uses
 * that same saved 4:5 crop as its source plane before applying its
 * validated homography and mask/clip.
 *
 * ## Mobile text contract REV1 (below 960px)
 *
 * Below the 960px Desktop breakpoint — the territory the Mobile Light/Dark
 * photo runtimes own (originally contracted for 320–430px, extended by the
 * QG/PO Hero photo alignment decision) — the text follows
 * `HERO_INTEMPOREL_MOBILE_TEXT_CONTRACT` (config/hero-intemporel-tokens.ts)
 * instead of the legacy flow below: NAME → DATES → TRAITS+CŒUR → optional
 * phrase, each centered on its variant's native box, sized in Hero-width
 * units, no context label. Light uses the separator baked into its frozen
 * plate (never a second one); Dark draws the runtime separator
 * reproduced from that same ornament. Desktop keeps the legacy flow.
 *
 * ## Text zone (mission sections 1, 5, 10)
 *
 * `text_zone_normalized` lays out a plain conditional vertical flow —
 * name, dates (if any, joined by an en dash — never
 * an orphaned separator when only one is present), shortPhrase (if
 * any) — nothing rendered, and no space reserved, for a field that has
 * no content.
 *
 * B02-L2 — the former context label ("Annonce & Hommage" / "Mémoire &
 * Hommage") is removed for good, without replacement text (QG/PO
 * decision). The legacy flow keeps the empty line it occupied (a
 * `::before` spacer in HeroIntemporel.module.css), so name, dates and
 * phrase never move to compensate.
 *
 * ## Name fitting (mission section 6, QG-locked three-tier rule)
 *
 * See `useFitDisplayName` below and
 * `HERO_INTEMPOREL_TYPOGRAPHY.displayedName`'s own docstring for the
 * exact tiers. Never truncates, ellipsizes, or drops a word at any
 * tier — only the font-size ever changes.
 *
 * ## Responsive (mission section 8) and Light/Dark (section 9)
 *
 * `skinVariant` alone picks WHICH of the 4 masters' own numbers apply;
 * the `960px` breakpoint picks desktop vs. mobile within that variant —
 * never `prefers-color-scheme`, never a mechanically-rescaled desktop
 * master standing in for mobile. Both the photo window and the text
 * zone carry their own desktop/mobile percentages as CSS custom
 * properties, switched with the master `<picture>` at the same
 * breakpoint. The browser selects exactly one raster source while the
 * component keeps one stable server/client DOM tree.
 *
 * ## Header/UI (mission section 7)
 *
 * The Studio's masters carry no logo, language indicator or CTA at all
 * now (by design — "le master ne porte plus l'UI"). This component
 * still renders none of its own: the HERITAGE logo header is already
 * real, live HTML surrounding every Guided Flow screen including this
 * one (`components/builder/BuilderScreen.tsx`, reused unchanged — the
 * mission's own "réutiliser les composants existants du Builder"), and
 * the actual "Continuer avec cette ambiance" CTA is
 * `HeroRevealStep.tsx`'s own real, accessible, keyboard-focusable
 * `<button type="submit">` (never a decorative fake one). Every
 * rendered string already goes through `translate(language, ...)`, so
 * "langue" is live in the sense that matters — the content itself is in
 * the family's own chosen language — rather than a second, redundant
 * language-switcher UI this Builder has no existing pattern for
 * (T01/`LanguageStep` is the one and only place language is chosen).
 *
 * ## Width — capped by the renderer itself (Étape 2, QG D2)
 *
 * `.hero` carries its own `max-width` (the desktop master's native
 * 1536px) in `HeroIntemporel.module.css`, so the Memorial assembler
 * never has to re-state it. `HeroRevealStep`'s `.stage` still caps at
 * the same value, which leaves T08 pixel-identical.
 *
 * ## Cultural compositions (13-B.01)
 *
 * A `composition` (config/hero-compositions) feeds the SAME Dark layers with
 * its own overlay, photo plane, text boxes, name territory, ink and type, and
 * adds its separator and inscription. Without one, nothing here changes. The
 * crop engine, the layer order and the fitting engines are shared.
 */
export interface HeroIntemporelProps {
  hero: HeroContent;
  /**
   * Only a resolved display URL is consumed — a short-lived signed URL
   * for authenticated memorials or an owned `blob:` URL for the guest
   * draft — never the `Media` row. The optional crop is the local V3
   * equivalent of `hero.photo.crop`; authenticated callers keep using
   * that canonical Hero field unchanged.
   */
  photo: { readUrl: string; crop?: HeroCrop | null } | null;
  skinVariant: SkinVariant;
  language: Language;
  /** A cultural declination; it imposes its own ambiance. Absent = universal. */
  composition?: HeroIntemporelComposition | null;
}

interface PctBox {
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
}

function photoWindowBox(spec: HeroRuntimeMasterSpec): PctBox {
  const [canvasW, canvasH] = spec.dimensionsPx;
  const { x, y, width, height } = spec.photoWindowPx;
  return {
    leftPct: (x / canvasW) * 100,
    topPct: (y / canvasH) * 100,
    widthPct: (width / canvasW) * 100,
    heightPct: (height / canvasH) * 100,
  };
}

function textZoneBox(spec: HeroRuntimeMasterSpec): PctBox {
  const [xFrac, yFrac, wFrac, hFrac] = spec.textZoneNormalized;
  return { leftPct: xFrac * 100, topPct: yFrac * 100, widthPct: wFrac * 100, heightPct: hFrac * 100 };
}

/** Both breakpoints' geometry as CSS custom properties, switched by the
 * 960px media query in HeroIntemporel.module.css. */
function boxStyleVars(prefix: string, desktop: PctBox, mobile: PctBox): CSSProperties {
  return {
    [`--${prefix}-xd`]: `${desktop.leftPct}%`,
    [`--${prefix}-yd`]: `${desktop.topPct}%`,
    [`--${prefix}-wd`]: `${desktop.widthPct}%`,
    [`--${prefix}-hd`]: `${desktop.heightPct}%`,
    [`--${prefix}-xm`]: `${mobile.leftPct}%`,
    [`--${prefix}-ym`]: `${mobile.topPct}%`,
    [`--${prefix}-wm`]: `${mobile.widthPct}%`,
    [`--${prefix}-hm`]: `${mobile.heightPct}%`,
  } as CSSProperties;
}

/**
 * Counts the ACTUAL visual lines an element's text currently wraps
 * into, via a `Range` over its text content — one client rect per
 * visual line for wrapped inline content (the standard DOM technique;
 * the element's OWN `getClientRects()` would just return its single
 * border box). Environments with no real layout engine (jsdom in
 * tests) simply don't implement `Range.getClientRects` — this fails
 * safe to "1 line" there rather than throwing, so this hook can never
 * crash a render, only skip fitting where real measurement isn't
 * possible.
 */
function countVisualLines(el: HTMLElement): number {
  const range = document.createRange();
  range.selectNodeContents(el);
  if (typeof range.getClientRects !== "function") return 1;
  const rects = range.getClientRects();
  return rects.length || 1;
}

export interface FitDisplayNameResult {
  ref: RefObject<HTMLHeadingElement | null>;
  fontSizePx: number | null;
  lines: number | null;
  /** Mobile Dark adaptive engine only: symmetric inline padding of a
   * balanced 2-line layout, and whether the chosen layout clears the art. */
  paddingInlinePx?: number;
  artClean?: boolean;
  /** True only once the algorithm has gone below the Studio's normal
   * minimum — mission section 6's documented "fallback extrême", never
   * silently indistinguishable from an ordinary tier-2 shrink. */
  usedExtremeFallback: boolean;
}

/**
 * QG Hero 375px long-name collision fix (post-Hero-Runtime-Fidelity
 * mini-mission). A forensic measurement against the real mobile master
 * PNGs (`hero-runtime-{light,dark}-mobile.png`) found that the botanical
 * decoration baked into the master is NOT at a fixed pixel distance from
 * the text zone's left edge — it is a fixed FRACTION of the Hero's own
 * rendered width (the master scales uniformly with the Hero box). Tier
 * 4's `extremeFallbackMinPx` (40px), by contrast, is a fixed ABSOLUTE
 * size, chosen once for "mobile" as a whole. At a wide-enough mobile
 * viewport (measured safe at 390px and 430px) that mismatch never
 * matters — 40px text stays comfortably clear of the branch. At the
 * narrowest real phone widths (measured colliding at 375px, confirmed
 * via a row-by-row pixel scan of the actual asset and cross-checked
 * against the live render), the SAME 40px text occupies a larger
 * fraction of a proportionally smaller box, and its last wrapped line
 * reaches into the branch.
 *
 * `NARROW_MOBILE_SAFE_AREA_MAX_WIDTH_PX`/`NARROW_MOBILE_SAFE_AREA_RATIO`/
 * `NARROW_MOBILE_SAFE_AREA_MIN_FONT_PX` below are that measurement's
 * direct result — QG-refined once already (an initial 75%/40px pass was
 * safe but visually over-fragmented "Marie-Charlotte de La Fontaine-
 * Delacroix-Beaumont du Plessis-Grandchamp" into 7 lines; QG's own
 * side-by-side comparison of three real-rendered options chose "Option
 * C" below for the best editorial result at the largest measured
 * margin). At 375px, the branch's leftmost extent (in the vertical band
 * a 4-line extreme name at this width reaches) sits comfortably clear of
 * 88% of `.displayedName`'s own (already-indented) available width —
 * measured margin ~40-45px, the most generous of the three options QG
 * compared, and still real/deliberate, not a bare minimum fit.
 * `NARROW_MOBILE_SAFE_AREA_MIN_FONT_PX` (32px) is a SEPARATE, narrow-
 * mobile-only floor — it never changes `extremeFallbackMinPx` (40px),
 * which stays exactly as Mission 035 v4 defined it for every other tier,
 * width and breakpoint (390px/430px/desktop mobile Tier 4 included).
 * This pair touches `.displayedName` ONLY inside Tier 4 (see `fit()`
 * below) and only under `NARROW_MOBILE_SAFE_AREA_MAX_WIDTH_PX`: Tiers
 * 1-3 — every normal name, "Éléonore Vasseur" included (measured at
 * 237.6px for its own widest line, comfortably inside the untouched,
 * full-width Tier 1-3 box) — never see either constant, and
 * 390px/430px/desktop take the exact original code path, unmodified.
 *
 * Mission 035 v4 section 6 (QG-locked) — the three-tier fitting
 * strategy this builds on; see `HERO_INTEMPOREL_TYPOGRAPHY.displayedName`'s
 * own docstring for the exact rule Tiers 1-4 implement. Runs client-side
 * only (`useLayoutEffect`, after the browser has laid out the real text
 * against the real font): the initial render (and any
 * server-rendered/no-JS view) shows the name at the nominal size —
 * `HeroIntemporel.module.css`'s own fallback — so there is no flash of
 * unstyled/invisible text, only a possible one-time downward adjustment
 * once real measurement is possible.
 *
 * NEVER truncates, ellipsizes, or drops a word at any tier — the full
 * name is always the element's `textContent`; only `fontSizePx` (every
 * tier) and, now, `maxWidth` (Tier 4, narrow mobile only) ever change.
 */
/** The Mobile Text Contract REV1 band, in the exact form the CSS module
 * switches on — so the fitting engine and the layout can never disagree
 * about which contract applies. */
// The Mobile photo runtimes' territory: every width below the Desktop breakpoint.
const MOBILE_TEXT_CONTRACT_MEDIA_QUERY = `(max-width: ${HERO_INTEMPOREL_BREAKPOINT_DESKTOP_PX - 0.02}px)`;
const DESKTOP_MEDIA_QUERY = `(min-width: ${HERO_INTEMPOREL_BREAKPOINT_DESKTOP_PX}px)`;

export interface MobileContractNameFit {
  fontSizePx: number;
  lines: number;
  usedExtremeFallback: boolean;
}

/**
 * Mobile Text Contract REV1 (`TYPOGRAPHY_CORRECTED.md`) — the
 * deterministic long-name engine, as a pure function of the Hero's own
 * width and a line-count probe (so it is unit-testable without a layout
 * engine):
 *
 *   1. nominal 10vw;
 *   2. wrap naturally, up to 2 lines;
 *   3. still more: reduce in 1px steps, never below the 7.6vw floor;
 *   4. still more at that floor: the exceptional 3rd line is allowed;
 *   5. still more: reduce in 1px steps, never below the 6.8vw extreme floor;
 *   6. never truncate or ellipsize — whatever remains is rendered whole.
 *
 * No legacy 72/48/40/32px value or 88% narrow cap takes part here.
 */
export function fitMobileContractName(
  heroWidthPx: number,
  measureLinesAt: (fontSizePx: number) => number,
): MobileContractNameFit {
  const t = HERO_INTEMPOREL_MOBILE_TEXT_CONTRACT.typography.name;
  const nominalPx = (heroWidthPx * t.vw) / 100;
  const normalMinPx = (heroWidthPx * t.normalMinVw) / 100;
  const extremeMinPx = (heroWidthPx * t.extremeMinVw) / 100;

  let size = nominalPx;
  let lines = measureLinesAt(size);
  while (lines > t.maxLinesNormal && size > normalMinPx) {
    size = Math.max(normalMinPx, size - 1);
    lines = measureLinesAt(size);
  }
  if (lines <= t.maxLinesExtreme) return { fontSizePx: size, lines, usedExtremeFallback: false };

  while (lines > t.maxLinesExtreme && size > extremeMinPx) {
    size = Math.max(extremeMinPx, size - 1);
    lines = measureLinesAt(size);
  }
  return { fontSizePx: size, lines, usedExtremeFallback: size < normalMinPx };
}

/**
 * Mobile Dark only (below 960px, QG final execution order) — the NAME is
 * sized against the frozen art itself. `HERO_INTEMPOREL_MOBILE_DARK_NAME_TERRITORY`
 * gives, per native column, the lowest point the art reaches above the
 * NAME's bottom anchor; a layout is CLEAN when every glyph's real ink top
 * stays below it (+ its clearance).
 *
 * Deterministic search, largest size first:
 *   - from the REV1 nominal 10vw down, in 0.5px steps;
 *   - at each size, the natural layout first (1 line when it fits, the
 *     box's own wrapping otherwise), then — only for a name that fits one
 *     line and has a break opportunity — the same name balanced on 2 lines;
 *   - the first CLEAN candidate wins: the largest clean size, and at equal
 *     size one line before two;
 *   - nothing clean down to the floor: the candidate with the smallest
 *     intrusion into the art (ties: larger size, then fewer lines).
 * The size depends on the actual name and the actual art — never one
 * fixed size per line count. Never truncates, ellipsizes or splits a word.
 */
const MOBILE_DARK_NAME_STEP_PX = 0.5;
/** Search bound only (never a target): the DATES' own REV1 size. */
const MOBILE_DARK_NAME_FLOOR_VW = 3.25;

export interface MobileDarkNameCandidate {
  lines: number;
  /** Deepest intrusion of any glyph's ink into the art territory, native px
   * (<= 0 means clean). */
  intrusionPx: number;
  paddingInlinePx: number;
}

export interface MobileDarkNameFit {
  fontSizePx: number;
  lines: number;
  paddingInlinePx: number;
  clean: boolean;
}

export function fitMobileDarkName(
  heroWidthPx: number,
  evaluate: (fontSizePx: number, balanceOnTwoLines: boolean) => MobileDarkNameCandidate | null,
  nominalVw: number = HERO_INTEMPOREL_MOBILE_TEXT_CONTRACT.typography.name.vw,
): MobileDarkNameFit {
  const nominalPx = (heroWidthPx * nominalVw) / 100;
  const floorPx = (heroWidthPx * MOBILE_DARK_NAME_FLOOR_VW) / 100;
  let fallback: MobileDarkNameFit | null = null;
  let fallbackIntrusion = Infinity;

  for (let size = nominalPx; ; size = Math.max(floorPx, size - MOBILE_DARK_NAME_STEP_PX)) {
    for (const balanceOnTwoLines of [false, true]) {
      const c = evaluate(size, balanceOnTwoLines);
      if (!c || c.lines > 2) continue;
      if (c.intrusionPx <= 0) {
        return { fontSizePx: size, lines: c.lines, paddingInlinePx: c.paddingInlinePx, clean: true };
      }
      if (c.intrusionPx < fallbackIntrusion) {
        fallbackIntrusion = c.intrusionPx;
        fallback = { fontSizePx: size, lines: c.lines, paddingInlinePx: c.paddingInlinePx, clean: false };
      }
    }
    if (size <= floorPx) break;
  }
  return fallback ?? { fontSizePx: nominalPx, lines: 1, paddingInlinePx: 0, clean: false };
}

/** Deepest intrusion (native px; <= 0 = clean) of the element's glyph ink
 * into the Mobile Dark art territory. `null` where no real text metrics
 * exist (jsdom): the caller then keeps the REV1 engine. */
function mobileDarkNameIntrusion(
  el: HTMLElement,
  heroRect: DOMRect,
  t: HeroNameTerritory = HERO_INTEMPOREL_MOBILE_DARK_NAME_TERRITORY,
): number | null {
  const ctx = document.createElement("canvas").getContext?.("2d");
  if (!ctx || typeof document.createRange !== "function") return null;
  const cs = getComputedStyle(el);
  const sizePx = parseFloat(cs.fontSize);
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const probe = ctx.measureText("H");
  // Ascent of the font's content area: a glyph's client rect starts there.
  const fontAscent = Number.isFinite(probe.fontBoundingBoxAscent) ? probe.fontBoundingBoxAscent : 0.924 * sizePx;
  const k = t.canvasPx[0] / heroRect.width;
  let worst = -Infinity;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? "";
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (/\s/.test(ch)) continue;
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const rect = range.getClientRects()[0];
      if (!rect) continue;
      const m = ctx.measureText(ch);
      const inkTop = (rect.top + fontAscent - m.actualBoundingBoxAscent - heroRect.top) * k;
      const x0 = (rect.left - m.actualBoundingBoxLeft - heroRect.left) * k;
      const x1 = (rect.left + m.actualBoundingBoxRight - heroRect.left) * k;
      const c0 = Math.max(0, Math.floor((x0 - t.xStart) / t.xStep));
      const c1 = Math.min(t.artLowestY.length - 1, Math.floor((x1 - t.xStart) / t.xStep));
      if (c1 < 0 || c0 > t.artLowestY.length - 1) {
        worst = Math.max(worst, Infinity);
        continue;
      }
      for (let c = c0; c <= c1; c++) worst = Math.max(worst, t.artLowestY[c] + t.clearancePx - inkTop);
    }
  }
  return worst === -Infinity ? 0 : worst;
}

const NARROW_MOBILE_SAFE_AREA_MAX_WIDTH_PX = 380;
const NARROW_MOBILE_SAFE_AREA_RATIO = 0.88;
/** A dedicated floor for Tier 4 on narrow mobile ONLY — deliberately
 * separate from `HERO_INTEMPOREL_TYPOGRAPHY.displayedName.extremeFallbackMinPx`
 * (40px), which remains the shared floor for every other width/breakpoint.
 * QG-validated ("Option C") as still comfortably legible at this one,
 * already-rare combination (Tier 4 AND narrower than 380px). */
const NARROW_MOBILE_SAFE_AREA_MIN_FONT_PX = 32;

export function useFitDisplayName(
  text: string,
  skinVariant: SkinVariant = "light",
  blockKey = "",
  composition: HeroIntemporelComposition | null = null,
): FitDisplayNameResult {
  const ref = useRef<HTMLHeadingElement | null>(null);
  const [result, setResult] = useState<{
    fontSizePx: number | null;
    lines: number | null;
    usedExtremeFallback: boolean;
    paddingInlinePx?: number;
    artClean?: boolean;
  }>({ fontSizePx: null, lines: null, usedExtremeFallback: false });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;

    const t = HERO_INTEMPOREL_TYPOGRAPHY.displayedName;

    const mobileContract =
      typeof window.matchMedia === "function" ? window.matchMedia(MOBILE_TEXT_CONTRACT_MEDIA_QUERY) : null;
    let disposed = false;

    function fitName() {
      if (!el) return;

      // Mobile Text Contract REV1 (below 960px): its own engine, sized
      // against the Hero's own width, never the legacy tiers below.
      if (mobileContract?.matches) {
        el.style.maxWidth = "";
        el.style.paddingInline = "";
        const heroRect = el.parentElement?.getBoundingClientRect();
        const heroWidthPx = heroRect?.width || window.innerWidth;

        // Mobile Dark: the art-aware adaptive engine (see fitMobileDarkName).
        const territory = composition?.mobile.nameTerritory;
        if (skinVariant === "dark" && heroRect && mobileDarkNameIntrusion(el, heroRect, territory) !== null) {
          const boxWidth = el.getBoundingClientRect().width;
          const fitted = fitMobileDarkName(heroWidthPx, (px, balanceOnTwoLines) => {
            el.style.fontSize = `${px}px`;
            el.style.paddingInline = "0px";
            let padding = 0;
            if (balanceOnTwoLines) {
              // Only a name that fits one line and can break is offered a
              // balanced 2-line layout; the box narrows symmetrically so it
              // stays centred, and `text-wrap: balance` evens the lines.
              if (countVisualLines(el) !== 1 || !/[\s-]/.test(text.trim())) return null;
              const r = document.createRange();
              r.selectNodeContents(el);
              const lineWidth = r.getBoundingClientRect().width;
              padding = Math.max(0, (boxWidth - lineWidth * 0.9) / 2);
              el.style.paddingInline = `${padding}px`;
            }
            const lines = countVisualLines(el);
            const intrusion = mobileDarkNameIntrusion(el, heroRect, territory) ?? 0;
            return { lines, intrusionPx: intrusion, paddingInlinePx: padding };
          }, composition?.mobile.nameNominalCqw);
          el.style.fontSize = `${fitted.fontSizePx}px`;
          el.style.paddingInline = `${fitted.paddingInlinePx}px`;
          setResult({
            fontSizePx: fitted.fontSizePx,
            lines: fitted.lines,
            usedExtremeFallback: !fitted.clean,
            paddingInlinePx: fitted.paddingInlinePx,
            artClean: fitted.clean,
          });
          return;
        }
        const fitted = fitMobileContractName(heroWidthPx, (px) => {
          el.style.fontSize = `${px}px`;
          return countVisualLines(el);
        });
        el.style.fontSize = `${fitted.fontSizePx}px`;
        setResult(fitted);
        return;
      }

      const isDesktop = window.innerWidth >= HERO_INTEMPOREL_BREAKPOINT_DESKTOP_PX;
      // A composition sizes its Desktop name on the Hero's own (layout) width.
      const composedPx = isDesktop && composition !== null
        ? ((el.parentElement?.parentElement?.clientWidth ?? 0) * composition.desktop.nameNominalCqw) / 100
        : 0;
      const maxPx = composedPx > 0 ? composedPx : isDesktop ? t.desktopPx : t.mobilePx;
      const normalMinPx = composedPx > 0 && composition !== null
        ? composedPx * composition.desktop.nameNormalMinRatio
        : isDesktop ? t.minNormalDesktopPx : t.minNormalMobilePx;

      const setSize = (px: number) => {
        el.style.fontSize = `${px}px`;
      };

      // Reset any narrow-mobile safe-area cap a PREVIOUS call of this
      // same effect left behind (e.g. a resize from a narrow phone to a
      // wider one, or a text change) before measuring anything below —
      // Tiers 1-3 must always measure against the element's normal,
      // uncapped width. Same for the Mobile Dark engine's balanced-layout
      // inset (a resize out of the sub-960px band).
      el.style.maxWidth = "";
      el.style.paddingInline = "";

      // Tier 1/2 — nominal size, then shrink (never below the NORMAL
      // floor) until it wraps into <= maxLinesNormal. A name that
      // already fits in 1 line at nominal never enters the loop at all
      // — "cible normale: 1 ligne" falls out of this for free.
      let size = maxPx;
      setSize(size);
      let lines = countVisualLines(el);
      while (lines > t.maxLinesNormal && size > normalMinPx) {
        size -= 1;
        setSize(size);
        lines = countVisualLines(el);
      }

      if (lines <= t.maxLinesNormal) {
        setResult({ fontSizePx: size, lines, usedExtremeFallback: false });
        return;
      }

      // Tier 3 — still over the normal cap at the normal floor: allow
      // one more line (mission's own "exception extrême: maximum 3
      // lignes") WITHOUT shrinking further yet.
      if (lines <= t.maxLinesExtreme) {
        setResult({ fontSizePx: normalMinPx, lines, usedExtremeFallback: false });
        return;
      }

      // Tier 4 — the documented fallback extrême: still over even the
      // 3-line allowance at the normal floor.
      //
      // QG Hero 375px long-name collision fix ("Option C", QG-validated):
      // only here, and only on narrow mobile (see this hook's own top
      // docstring for the measured evidence), cap the element's own
      // width to the measured safe fraction BEFORE shrinking, so the
      // shrink loop's own `countVisualLines` re-measurement — and
      // therefore the final wrapped width — reflects the safe area, not
      // the full zone. The shrink floor is ALSO narrowed for this one
      // case only (`extremeFloorPx`) — `t.extremeFallbackMinPx` itself
      // is never reassigned, so every other width/breakpoint keeps
      // exactly Mission 035 v4's own 40px floor.
      let extremeFloorPx: number = t.extremeFallbackMinPx;
      if (!isDesktop && window.innerWidth <= NARROW_MOBILE_SAFE_AREA_MAX_WIDTH_PX) {
        el.style.maxWidth = `${NARROW_MOBILE_SAFE_AREA_RATIO * 100}%`;
        extremeFloorPx = NARROW_MOBILE_SAFE_AREA_MIN_FONT_PX;
        // `lines` above was measured against the now-stale, uncapped
        // width — re-measure immediately so the loop below (and its
        // entry condition) reflects the real, narrower box.
        lines = countVisualLines(el);
      }

      // Shrink further, the smallest amount needed, down to (never past)
      // the applicable floor.
      while (lines > t.maxLinesExtreme && size > extremeFloorPx) {
        size -= 1;
        setSize(size);
        lines = countVisualLines(el);
      }
      setResult({ fontSizePx: size, lines, usedExtremeFallback: size < normalMinPx });
    }

    function fit() {
      if (!el) return;
      fitName();
      const nameSizePx = fitDesktopBlock(el, composition?.desktop.seal);
      if (nameSizePx !== null) {
        const lines = countVisualLines(el);
        setResult((previous) => ({ ...previous, fontSizePx: nameSizePx, lines }));
      }
    }

    fit();
    window.addEventListener("resize", fit);
    // Re-measure once the real webfonts are in: a measurement taken
    // against a fallback face would count lines for the wrong glyphs.
    document.fonts?.ready.then(() => {
      if (!disposed) fit();
    });
    return () => {
      disposed = true;
      window.removeEventListener("resize", fit);
    };
  }, [text, skinVariant, blockKey, composition]);

  return { ref, ...result };
}

/** L7-F — a phrase line prints over the wax seal of the Desktop scene. */
type DesktopSeal = { readonly left: number; readonly top: number };

function phraseHitsSeal(phraseEl: HTMLElement, hero: DOMRect, seal: DesktopSeal): boolean {
  // Not laid out (hidden, or no layout engine): nothing to measure.
  if (phraseEl.getBoundingClientRect().width === 0) return false;
  const range = document.createRange();
  range.selectNodeContents(phraseEl);
  const rects = Array.from(range.getClientRects());
  const left = hero.left + hero.width * seal.left;
  const top = hero.top + hero.width * seal.top;
  // The middle of the script's tall content box is its x-height band.
  return rects.some((r) => r.width > 0 && r.right > left && (r.top + 2 * r.bottom) / 3 > top);
}

/** L7-F — Desktop: keeps the whole block (name, dates, phrase) inside the
 * clipping text zone and the phrase clear of the wax seal (see `HERO_INTEMPOREL_DESKTOP_BLOCK_STEPS`). Answers the
 * name's size when it had to yield, `null` when it keeps its own. */
function fitDesktopBlock(nameEl: HTMLElement, seal: DesktopSeal = HERO_INTEMPOREL_DESKTOP_SEAL): number | null {
  const zone = nameEl.parentElement;
  if (!zone) return null;
  const datesEl = zone.querySelector<HTMLElement>("[data-hero-dates]");
  const phraseEl = zone.querySelector<HTMLElement>("[data-hero-phrase]");
  // Back to the style sheet's sizes before measuring (resize, new text).
  datesEl?.style.removeProperty("font-size");
  phraseEl?.style.removeProperty("font-size");
  phraseEl?.style.removeProperty("max-width");
  if (window.innerWidth < HERO_INTEMPOREL_BREAKPOINT_DESKTOP_PX) return null;

  const sizeOf = (el: HTMLElement | null) => (el ? parseFloat(getComputedStyle(el).fontSize) || 0 : 0);
  const last = phraseEl ?? datesEl ?? nameEl;
  const nominal = { name: sizeOf(nameEl), dates: sizeOf(datesEl), phrase: sizeOf(phraseEl) };
  const applied = { ...nominal };
  const apply = (part: "name" | "dates" | "phrase", el: HTMLElement | null, px: number) => {
    if (!el || applied[part] === px) return;
    el.style.fontSize = `${px}px`;
    applied[part] = px;
  };
  const hero = zone.parentElement?.getBoundingClientRect();
  const overflows = () => {
    if (phraseEl && hero && phraseEl.style.maxWidth === "" && phraseHitsSeal(phraseEl, hero, seal)) {
      // Measured on screen, applied in layout px (the Hero may be drawn scaled).
      const box = phraseEl.getBoundingClientRect();
      const scale = phraseEl.offsetWidth > 0 ? box.width / phraseEl.offsetWidth : 1;
      const width = hero.left + hero.width * seal.left - box.left;
      phraseEl.style.maxWidth = `${Math.floor(width / (scale || 1))}px`;
    }
    return last.getBoundingClientRect().bottom > zone.getBoundingClientRect().bottom;
  };
  const fitted = fitHeroIntemporelDesktopBlock(nominal, (sizes) => {
    apply("name", nameEl, sizes.name);
    apply("dates", datesEl, sizes.dates);
    apply("phrase", phraseEl, sizes.phrase);
    return overflows();
  });
  return fitted.name === nominal.name ? null : fitted.name;
}

/** One contract box as left/width/vertical-center percentages of its
 * variant's own native scene. */
function contractBoxVars(prefix: string, box: readonly [number, number, number, number], canvas: readonly [number, number]) {
  const [canvasW, canvasH] = canvas;
  const [x0, y0, x1, y1] = box;
  return {
    [`--mt-${prefix}-x`]: `${(x0 / canvasW) * 100}%`,
    [`--mt-${prefix}-w`]: `${((x1 - x0) / canvasW) * 100}%`,
    [`--mt-${prefix}-cy`]: `${(((y0 + y1) / 2) / canvasH) * 100}%`,
    [`--mt-${prefix}-y1`]: `${(y1 / canvasH) * 100}%`,
  };
}

/** A composition's boxes in the shape of the universal text contract. Its
 * phrase is placed by its own percentages (the generic composition sheet). */
function composedTextContract({ mobile }: HeroIntemporelComposition) {
  return {
    canvasPx: [mobile.photo.canvasPx.width, mobile.photo.canvasPx.height],
    axisX: mobile.axisX,
    nameBox: mobile.nameBox,
    datesBox: mobile.datesBox,
    separator: { bbox: mobile.separatorBox },
    phraseBox: mobile.separatorBox,
  } as const;
}

/** A composition's colours, type and lengths, for the one generic style
 * sheet every Intemporel composition shares. */
function compositionVars({ ink, fonts, mobile, desktop }: HeroIntemporelComposition): CSSProperties {
  const ratio = ({ canvasPx }: { canvasPx: { width: number; height: number } }) => `${canvasPx.width} / ${canvasPx.height}`;
  return {
    "--hero-ink-primary": ink.primary,
    "--hero-ink-secondary": ink.secondary,
    "--hero-ink-accent": ink.accent,
    "--hc-ratio-m": ratio(mobile.photo),
    "--hc-ratio-d": ratio(desktop.photo),
    "--hc-name-font": fonts.name,
    "--hc-dates-font": fonts.dates,
    "--hc-phrase-font": fonts.phrase,
    "--hc-name-m": `${mobile.nameNominalCqw}cqw`,
    "--hc-name-d": `${desktop.nameNominalCqw}cqw`,
    "--hc-dates-m": `${mobile.dates.sizeCqw}cqw`,
    "--hc-dates-lh-m": mobile.dates.lineHeight,
    "--hc-dates-ls-m": `${mobile.dates.letterSpacingEm}em`,
    "--hc-dates-d": `${desktop.dates.sizeCqw}cqw`,
    "--hc-dates-lh-d": desktop.dates.lineHeight,
    "--hc-dates-ls-d": `${desktop.dates.letterSpacingEm}em`,
    "--hc-dates-gap-d": `${desktop.dates.marginTopCqw}cqw`,
    "--hc-sep-w-d": `${desktop.separator.widthCqw}cqw`,
    "--hc-sep-gap-d": `${desktop.separator.marginTopCqw}cqw`,
    "--hc-phrase-m": `${mobile.phrase.sizeCqw}cqw`,
    "--hc-phrase-lh-m": mobile.phrase.lineHeight,
    "--hc-phrase-ls-m": `${mobile.phrase.letterSpacingEm}em`,
    "--hc-phrase-x-m": `${mobile.phrase.leftPct}%`,
    "--hc-phrase-y-m": `${mobile.phrase.topPct}%`,
    "--hc-phrase-w-m": `${mobile.phrase.widthPct}%`,
    "--hc-phrase-d": `${desktop.phrase.sizeCqw}cqw`,
    "--hc-phrase-lh-d": desktop.phrase.lineHeight,
    "--hc-phrase-ls-d": `${desktop.phrase.letterSpacingEm}em`,
    "--hc-phrase-gap-d": `${desktop.phrase.marginTopCqw}cqw`,
  } as CSSProperties;
}

/** Mobile Text Contract REV1 — the variant's native boxes as CSS custom
 * properties, consumed only inside the sub-960px media query. */
function mobileTextContractVars(skinVariant: SkinVariant, composition: HeroIntemporelComposition | null): CSSProperties {
  const m = composition === null ? HERO_INTEMPOREL_MOBILE_TEXT_CONTRACT[skinVariant] : composedTextContract(composition);
  const [canvasW, canvasH] = m.canvasPx;
  const [sx0, sy0, sx1, sy1] = m.separator.bbox;
  return {
    ...contractBoxVars("name", m.nameBox, m.canvasPx),
    ...contractBoxVars("dates", m.datesBox, m.canvasPx),
    ...contractBoxVars("phrase", m.phraseBox, m.canvasPx),
    "--mt-axis": `${(m.axisX / canvasW) * 100}%`,
    "--mt-sep-x": `${(sx0 / canvasW) * 100}%`,
    "--mt-sep-y": `${(sy0 / canvasH) * 100}%`,
    "--mt-sep-w": `${((sx1 - sx0) / canvasW) * 100}%`,
    "--mt-sep-h": `${((sy1 - sy0) / canvasH) * 100}%`,
  } as CSSProperties;
}

/** Dark only (REV1 `MAPPING_DARK.md`): the runtime traits+cœur — the
 * Light plate's own baked ornament, reproduced from its measured
 * geometry (`HERO_INTEMPOREL_MOBILE_SEPARATOR_GEOMETRY`). Purely
 * decorative; laid out (and visible) only below 960px. */
function MobileRuntimeSeparator() {
  const g = HERO_INTEMPOREL_MOBILE_SEPARATOR_GEOMETRY;
  return (
    <svg
      className={styles.mobileSeparator}
      viewBox={g.viewBox}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
      focusable="false"
      data-hero-mobile-text-contract="runtime-separator"
    >
      <g stroke="currentColor" fill="none" strokeLinecap="butt" strokeLinejoin="round">
        <path d={`M${g.leftRule[0]} ${g.ruleY} H${g.leftRule[1]}`} strokeWidth={g.ruleStrokeWidth} />
        <path d={`M${g.rightRule[0]} ${g.ruleY} H${g.rightRule[1]}`} strokeWidth={g.ruleStrokeWidth} />
        <path d={g.heartPath} strokeWidth={g.heartStrokeWidth} />
      </g>
    </svg>
  );
}

/**
 * COR-01 — one picture, one request: every file is a `<source>`, so that no
 * browser starts the phone's artwork on a computer while React assembles the
 * picture (WebKit read the bare `<img src>` first and downloaded both).
 */
function HeroArtwork({ variant, desktopSrc, mobileSrc, ...image }: {
  variant: SkinVariant;
  desktopSrc: string;
  mobileSrc: string;
  className: string;
} & { [layer: `data-hero-${string}`]: string }) {
  const desktopAvif = decorDerivative(desktopSrc);
  const mobileAvif = decorDerivative(mobileSrc);
  return (
    <picture data-hero-responsive-artwork={variant}>
      {desktopAvif !== undefined && <source media={DESKTOP_MEDIA_QUERY} type="image/avif" srcSet={desktopAvif} />}
      <source media={DESKTOP_MEDIA_QUERY} srcSet={desktopSrc} />
      {mobileAvif !== undefined && <source type="image/avif" srcSet={mobileAvif} />}
      <source srcSet={mobileSrc} />
      <img fetchPriority="high" src={NO_DOWNLOAD_PIXEL} alt="" aria-hidden="true" {...image} />
    </picture>
  );
}

export function HeroIntemporel({
  hero,
  photo,
  skinVariant: requestedVariant,
  language,
  composition = null,
}: HeroIntemporelProps) {
  const skinVariant: SkinVariant = composition?.variant ?? requestedVariant;
  const { imageSize, photoFailed, photoImageProps } = useHeroImageSize();
  const mobileLightMaskId = `hero-mobile-light-photo-mask-${useId().replace(/:/g, "")}`;
  const desktopLightClipId = `hero-desktop-light-photo-clip-${useId().replace(/:/g, "")}`;
  const desktopDarkClipId = `hero-desktop-dark-photo-clip-${useId().replace(/:/g, "")}`;

  const { desktop, mobile } = HERO_INTEMPOREL_RUNTIME_MASTER_SPECS[skinVariant];

  const crop = photo?.crop ?? hero.photo?.crop ?? NEUTRAL_HERO_CROP;
  // 13-L2 — Intemporel's dezoom floor 0,85: below the cover zoom the photo
  // stays at the top of its window and the freed bottom is the Polaroid's
  // own thick margin (validation des observations techniques § 1). A crop
  // at zoom ≥ 1 is never under-filled: its render is the historical one.
  const geometry = resolveHeroCropGeometry(imageSize, crop, HERO_CROP_PROFILES.intemporel);
  const underfilled = isHeroCropUnderfilled(geometry);
  const polaroidMarginStyle = { background: HERO_INTEMPOREL_POLAROID_MARGIN_COLOR } as const;

  const dateRangeText = formatHeroDateRange(hero.birth, hero.death, language);

  const {
    ref: nameRef,
    fontSizePx: nameFontSizePx,
    paddingInlinePx: namePaddingInlinePx,
    artClean: nameArtClean,
  } = useFitDisplayName(hero.displayName ?? "", skinVariant, `${dateRangeText ?? ""}\n${hero.shortPhrase ?? ""}`, composition);

  const photoWindowVars = boxStyleVars("win", photoWindowBox(desktop), photoWindowBox(mobile));
  const textZoneVars = {
    ...boxStyleVars(
      "tz",
      textZoneBox(composition === null ? desktop : { ...desktop, textZoneNormalized: composition.desktop.textZoneNormalized }),
      textZoneBox(mobile),
    ),
    ...mobileTextContractVars(skinVariant, composition),
  } as CSSProperties;
  const mobileLightPhotoTransform = heroMobileLightPhotoCssTransform();
  const mobileDarkPhoto: HeroProjectedPhoto = composition?.mobile.photo ?? HERO_INTEMPOREL_MOBILE_DARK_PHOTO_RUNTIME;
  const desktopDarkPhoto: HeroProjectedPhoto = composition?.desktop.photo ?? HERO_INTEMPOREL_DESKTOP_DARK_PHOTO_RUNTIME;
  const { width: mobileDarkW, height: mobileDarkH } = mobileDarkPhoto.canvasPx;
  const { width: desktopDarkW, height: desktopDarkH } = desktopDarkPhoto.canvasPx;
  const mobileDarkPhotoTransform = heroMobileDarkPhotoCssTransform(mobileDarkPhoto);
  const desktopLightPhotoTransform = heroDesktopLightPhotoCssTransform();
  const desktopLightPhotoClipPoints = heroDesktopLightPhotoClipPoints();
  const desktopDarkPhotoTransform = heroDesktopDarkPhotoCssTransform(desktopDarkPhoto);
  const desktopDarkPhotoClipPoints = heroDesktopDarkPhotoClipPoints(desktopDarkPhoto);

  return (
    <SkinScope skin="intemporel" skinVariant={skinVariant}>
      <div
        className={`${styles.hero} ${cormorantGaramond.variable} ${laBelleAurore.variable}${composition === null ? "" : ` ${composed.composed}`}`}
        style={composition === null ? undefined : compositionVars(composition)}
        data-hero-composition={composition?.id}
      >
        {photo !== null && (
          <>
            {/* The legacy axis-aligned window belongs to the universal masters. */}
            {composition === null && (
            <div className={styles.photoWindow} style={photoWindowVars}>
              {/* Never a static asset next/image can optimize, and never
                  persisted — Mission 030's short-lived signed read URL. */}
              {underfilled && <span className={styles.polaroidMargin} style={polaroidMarginStyle} aria-hidden="true" />}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photo.readUrl}
                alt={translate(language, "hero.photoAlt")}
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
            </div>
            )}

            {skinVariant === "light" && (
              <svg
                className={styles.mobileLightPhotoRuntime}
                viewBox="0 0 941 1672"
                preserveAspectRatio="xMidYMid meet"
                focusable="false"
                data-hero-mobile-light-layer="projected-masked-photo"
              >
                <defs>
                  <mask
                    id={mobileLightMaskId}
                    x="0"
                    y="0"
                    width="941"
                    height="1672"
                    maskUnits="userSpaceOnUse"
                    style={{ maskType: "luminance" }}
                  >
                    <image
                      href={HERO_INTEMPOREL_MOBILE_LIGHT_PHOTO_RUNTIME.maskSrc}
                      x="0"
                      y="0"
                      width="941"
                      height="1672"
                      preserveAspectRatio="none"
                    />
                  </mask>
                </defs>
                <g mask={`url(#${mobileLightMaskId})`}>
                  <foreignObject x="0" y="0" width="941" height="1672">
                    <div
                      className={styles.mobileLightLogicalRaster}
                      style={{ transform: mobileLightPhotoTransform }}
                    >
                      {underfilled && <span className={styles.polaroidMargin} style={polaroidMarginStyle} aria-hidden="true" />}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={photo.readUrl}
                        alt={translate(language, "hero.photoAlt")}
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
            )}

            {skinVariant === "dark" && (
              <svg
                className={styles.mobileDarkPhotoRuntime}
                viewBox={`0 0 ${mobileDarkW} ${mobileDarkH}`}
                preserveAspectRatio="xMidYMid meet"
                focusable="false"
                data-hero-mobile-dark-layer="projected-photo"
              >
                <foreignObject x="0" y="0" width={mobileDarkW} height={mobileDarkH}>
                  <div
                    className={styles.mobileDarkLogicalRaster}
                    style={{ transform: mobileDarkPhotoTransform }}
                  >
                    {underfilled && <span className={styles.polaroidMargin} style={polaroidMarginStyle} aria-hidden="true" />}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={photo.readUrl}
                      alt={translate(language, "hero.photoAlt")}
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
              </svg>
            )}

            {skinVariant === "light" && (
              <svg
                className={styles.desktopLightPhotoRuntime}
                viewBox="0 0 1672 941"
                preserveAspectRatio="xMidYMid meet"
                focusable="false"
                data-hero-desktop-light-layer="projected-clipped-photo"
              >
                <defs>
                  <clipPath id={desktopLightClipId} clipPathUnits="userSpaceOnUse">
                    <polygon points={desktopLightPhotoClipPoints} />
                  </clipPath>
                </defs>
                <g clipPath={`url(#${desktopLightClipId})`}>
                  <foreignObject x="0" y="0" width="1672" height="941">
                    <div
                      className={styles.desktopLightLogicalRaster}
                      style={{ transform: desktopLightPhotoTransform }}
                    >
                      {underfilled && <span className={styles.polaroidMargin} style={polaroidMarginStyle} aria-hidden="true" />}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={photo.readUrl}
                        alt={translate(language, "hero.photoAlt")}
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
            )}

            {skinVariant === "dark" && (
              <svg
                className={styles.desktopDarkPhotoRuntime}
                viewBox={`0 0 ${desktopDarkW} ${desktopDarkH}`}
                preserveAspectRatio="xMidYMid meet"
                focusable="false"
                data-hero-desktop-dark-layer="projected-clipped-photo"
              >
                <defs>
                  <clipPath id={desktopDarkClipId} clipPathUnits="userSpaceOnUse">
                    <polygon points={desktopDarkPhotoClipPoints} />
                  </clipPath>
                </defs>
                <g clipPath={`url(#${desktopDarkClipId})`}>
                  <foreignObject x="0" y="0" width={desktopDarkW} height={desktopDarkH}>
                    <div
                      className={styles.desktopDarkLogicalRaster}
                      style={{ transform: desktopDarkPhotoTransform }}
                    >
                      {underfilled && <span className={styles.polaroidMargin} style={polaroidMarginStyle} aria-hidden="true" />}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={photo.readUrl}
                        alt={translate(language, "hero.photoAlt")}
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
            )}
          </>
        )}

        {/* COR-01 — the one artwork drawn: the Studio's authoritative overlay or
            plate, as its AVIF derivative where the browser reads it, as the
            Master itself otherwise. The former full runtime master was
            downloaded too, and hidden at every width: no longer requested. */}
        {skinVariant === "light" && (
          <HeroArtwork
            variant="light"
            desktopSrc={HERO_INTEMPOREL_DESKTOP_LIGHT_PHOTO_RUNTIME.overlaySrc}
            mobileSrc={HERO_INTEMPOREL_MOBILE_LIGHT_PHOTO_RUNTIME.plateSrc}
            className={`${styles.mobileLightRuntimePlate} ${styles.desktopLightRuntimeOverlay}`}
            data-hero-mobile-light-layer="clean-plate"
            data-hero-desktop-light-layer="authoritative-overlay"
          />
        )}

        {skinVariant === "dark" && (
          <HeroArtwork
            variant="dark"
            desktopSrc={desktopDarkPhoto.overlaySrc}
            mobileSrc={mobileDarkPhoto.overlaySrc}
            className={`${styles.mobileDarkRuntimeOverlay} ${styles.desktopDarkRuntimeOverlay}`}
            data-hero-mobile-dark-layer="authoritative-overlay"
            data-hero-desktop-dark-layer="authoritative-overlay"
          />
        )}

        {composition !== null && composition.inscription !== null && (
          <>
            {(["mobile", "desktop"] as const).map((format) => (
              <span key={format} className={composed[format]}>
                <CulturalInscriptionLayer
                  inscription={composition.inscription!}
                  ink={composition.inscriptionInk}
                  box={composition[format].inscriptionBox}
                  zIndex={20}
                />
              </span>
            ))}
          </>
        )}

        <div
          className={composition === null ? styles.textZone : `${styles.textZone} ${composed.textZone}`}
          style={textZoneVars}
          data-hero-mobile-light-layer={skinVariant === "light" ? "dynamic-content" : undefined}
          data-hero-mobile-dark-layer={skinVariant === "dark" ? "dynamic-content" : undefined}
          data-hero-desktop-light-layer={skinVariant === "light" ? "dynamic-content" : undefined}
          data-hero-desktop-dark-layer={skinVariant === "dark" ? "dynamic-content" : undefined}
        >
          <h1
            ref={nameRef}
            className={composition === null ? styles.displayedName : `${styles.displayedName} ${composed.name}`}
            style={
              nameFontSizePx !== null
                ? {
                    fontSize: `${nameFontSizePx}px`,
                    ...(namePaddingInlinePx !== undefined ? { paddingInline: `${namePaddingInlinePx}px` } : {}),
                  }
                : undefined
            }
            data-hero-name-fit={nameArtClean === undefined ? undefined : nameArtClean ? "clean" : "least-intrusion"}
          >
            {hero.displayName}
          </h1>
          {dateRangeText !== null && <p className={composition === null ? styles.dates : `${styles.dates} ${composed.dates}`} data-hero-dates="">{dateRangeText}</p>}
          {composition === null && HERO_INTEMPOREL_MOBILE_TEXT_CONTRACT[skinVariant].separator.mode === "runtime" && (
            <MobileRuntimeSeparator />
          )}
          {composition !== null && (
            <picture className={composed.separator} data-hero-composed-separator="">
              <source media={DESKTOP_MEDIA_QUERY} srcSet={composition.desktop.separator.src} />
              <img src={composition.mobile.separatorSrc} alt="" aria-hidden="true" draggable={false} />
            </picture>
          )}
          {hero.shortPhrase !== null && <p className={composition === null ? styles.shortPhrase : `${styles.shortPhrase} ${composed.phrase}`} data-hero-phrase="">{hero.shortPhrase}</p>}
        </div>
      </div>
    </SkinScope>
  );
}
