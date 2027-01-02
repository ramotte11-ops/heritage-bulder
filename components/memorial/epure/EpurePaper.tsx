"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Language } from "@/config/languages";
import type { Skin, SkinVariant } from "@/config/skins";
import {
  EPURE_NOISE_ALPHA,
  type BandPaperFormat,
  type BandPaperTokens,
  type EpurePaperFormat,
  type EpurePaperTokens,
} from "@/config/epure-paper";
import { SkinScope } from "@/components/memorial/SkinScope";
import { decorVars } from "@/lib/memorial/decor/decor-layers";
import styles from "./EpurePaper.module.css";

/**
 * 13-L4 — the paper of the Épure editorial rubriques: the V2 decor engine
 * (Master top + extensible CSS paper + authentic Master bottom), shared by
 * the four Épure renderers instead of being restated four times.
 *
 * Mobile below 1024 px of REAL container width, Desktop from 1024 px,
 * capped at 1448 px (container queries, never the viewport). Every length
 * of the rubrique inside is in canvas px through `--u` (one canvas pixel
 * at the rendered width). The only JavaScript measure is the extension
 * height (ResizeObserver), purely decorative: without it the content still
 * reads, on the Master alone.
 */

/** Coarse SVG noise of the engine, `alpha` its opacity (soft-light). */
function coarseNoise(alpha: number): string {
  return `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='900' height='900'><filter id='n' x='0' y='0'><feTurbulence type='fractalNoise' baseFrequency='0.006' numOctaves='3' stitchTiles='stitch' seed='11'/><feColorMatrix type='saturate' values='0'/><feComponentTransfer><feFuncA type='linear' slope='0' intercept='${alpha}'/></feComponentTransfer></filter><rect width='100%25' height='100%25' filter='url(%23n)'/></svg>")`;
}

function imageSet({ avif, webp }: { avif: string; webp: string }): string {
  return `image-set(url(${avif}) type("image/avif"), url(${webp}) type("image/webp"))`;
}

function formatVars(prefix: "m" | "d", format: EpurePaperFormat | BandPaperFormat): Record<string, string | number> {
  // 13-B.04 — a band is one layer, as wide as the canvas, repeated down.
  const surface =
    "band" in format
      ? { images: imageSet(format.band), tileWidth: format.canvas.width }
      : {
          images: `url(${format.grain.src}), ${coarseNoise(format.noiseAlpha ?? EPURE_NOISE_ALPHA)}, url(${format.tone})`,
          tileWidth: format.grain.tileWidth,
        };
  return {
    ...decorVars({ [`--${prefix}-master`]: imageSet(format.master), [`--${prefix}-paper-images`]: surface.images }),
    [`--${prefix}-grain-w`]: surface.tileWidth,
    [`--${prefix}-cw`]: format.canvas.width,
    [`--${prefix}-ch`]: format.canvas.height,
    [`--${prefix}-cut`]: format.cutY,
    [`--${prefix}-fade`]: format.fadePx,
  };
}

export interface EpurePaperProps {
  tokens: EpurePaperTokens | BandPaperTokens;
  /** The skin scope drawn; Épure Light unless a cultural sheet says so. */
  skin?: Skin;
  skinVariant?: SkinVariant;
  language: Language;
  /** The rubrique's own font variables (next/font `.variable` classes). */
  fontClassName: string;
  /** The rubrique's content box (paddings, flow). */
  contentClassName: string;
  testId: string;
  /** Extra data attributes for the section (tests, states). */
  data?: Record<`data-${string}`, string | number | undefined>;
  children: ReactNode;
}

export function EpurePaper({ tokens, skin = "epure", skinVariant = "light", language, fontClassName, contentClassName, testId, data, children }: EpurePaperProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [extension, setExtension] = useState(0);

  useEffect(() => {
    const section = sectionRef.current;
    if (section === null) return;
    const measure = () => {
      const { width, height } = section.getBoundingClientRect();
      // The active canvas (Mobile or Desktop) is the one the style sheet
      // retained for this container width.
      const style = getComputedStyle(section);
      const canvasW = parseFloat(style.getPropertyValue("--cw")) || tokens.mobile.canvas.width;
      const canvasH = parseFloat(style.getPropertyValue("--ch")) || tokens.mobile.canvas.height;
      const masterHeight = (width * canvasH) / canvasW;
      setExtension(Math.max(0, Math.round((height - masterHeight) * 10) / 10));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(section);
    return () => observer.disconnect();
  }, [tokens]);

  const extended = extension > 0.5;

  return (
    <SkinScope skin={skin} skinVariant={skinVariant}>
      <div className={`${styles.wrap} ${fontClassName}`} lang={language}>
        <section
          ref={sectionRef}
          className={styles.section}
          data-testid={testId}
          data-extended={extended}
          style={
            {
              ...formatVars("m", tokens.mobile),
              ...formatVars("d", tokens.desktop),
              "--ext": `${extension}px`,
            } as CSSProperties
          }
          {...data}
        >
          <div className={styles.master} aria-hidden="true" />
          <div className={styles.bottom} aria-hidden="true" />
          {extended && <div className={styles.paper} aria-hidden="true" />}
          <div className={`${styles.content} ${contentClassName}`}>{children}</div>
        </section>
      </div>
    </SkinScope>
  );
}
