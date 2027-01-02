import type { CSSProperties } from "react";
import { DECOR_DERIVATIVES } from "@/config/decor-derivatives";

/**
 * COR-01 — how a decor drawn by CSS reaches the browser.
 *
 * Two independent rules, both carried by the value itself so that no style
 * sheet has to repeat them:
 *
 * - LIGHTER FILE. A Studio Master (PNG, lossless WebP) is never replaced: the
 *   browser receives its AVIF derivative (config/decor-derivatives.ts) when it
 *   understands `image-set(… type())`, and the Master itself otherwise. The
 *   switch is `--decor-avif`, declared once in styles/globals.css.
 * - LATER. While its section is still far below the screen, the memorial deck
 *   sets `--decor-gate: none` (components/memorial/assembly/decor-gate.ts) and
 *   the decor is not requested. Anywhere else the gate is absent and the
 *   decor is drawn at once.
 */

const MASTER_URL = /url\("?(\/assets\/[^"()]+\.(png|webp))"?\)/g;

/** The AVIF derivative of a Master, when it has one. */
export function decorDerivative(masterSrc: string): string | undefined {
  return DECOR_DERIVATIVES[masterSrc];
}

/**
 * The file to draw outside CSS and `<picture>` (an SVG `<image>`), chosen in
 * the browser: only for what is mounted by a gesture, never server-rendered.
 */
export function decorFile(masterSrc: string): string {
  const avif = decorDerivative(masterSrc);
  const reads = typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("background-image", 'image-set(url("/decor.avif") type("image/avif"))');
  return avif !== undefined && reads ? avif : masterSrc;
}

/**
 * `{ "--m-src": "url(/assets/…/master.png)" }` or `{ backgroundImage: … }` →
 * the same declarations, drawn from the derivatives and held back by the gate.
 * Layers that are not Masters (gradients, inline SVG, `image-set`) are kept.
 */
export function decorLayers(layers: Readonly<Record<string, string>>): CSSProperties {
  return decorVars(layers) as CSSProperties;
}

/** The same, for a style still being assembled as plain custom properties. */
export function decorVars(layers: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [property, value] of Object.entries(layers)) {
    const derived = value.replace(MASTER_URL, (master, src: string, format: string) => {
      const avif = decorDerivative(src);
      return avif === undefined ? master : `image-set(url(${avif}) type("image/avif"), ${master} type("image/${format}"))`;
    });
    if (derived === value) {
      out[property] = `var(--decor-gate, ${value})`;
      continue;
    }
    const light = property.startsWith("--") ? `${property}-avif` : `--decor-${property}-avif`;
    out[light] = `var(--decor-avif) ${derived}`;
    out[property] = `var(--decor-gate, var(${light}, ${value}))`;
  }
  return out;
}
