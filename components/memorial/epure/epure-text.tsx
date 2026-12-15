"use client";

import { useLayoutEffect, type ReactNode, type RefObject } from "react";
import {
  avisNameSerif,
  ebGaramond,
  ebGaramondItalic,
  inter,
  offeringsMediumSerif,
  playfairDisplay,
} from "@/components/builder/fonts";

/**
 * 13-L4 — text helpers shared by the Épure editorial rubriques.
 */

/** Every face the Épure rubriques draw with, already loaded by the app
 * (no new font): Playfair Display 500 (names), Inter 400 (dates), EB
 * Garamond 400 / 400 italic / 500 / 600. */
export const EPURE_FONT_CLASSES = [
  playfairDisplay.variable,
  inter.variable,
  ebGaramond.variable,
  ebGaramondItalic.variable,
  offeringsMediumSerif.variable,
  avisNameSerif.variable,
].join(" ");

export const EPURE_NAME_NORMAL_MIN = 0.76;
export const EPURE_NAME_EXTREME_MIN = 0.68;

/**
 * Long-name rule of the Épure editorial contracts: at most two balanced
 * lines at the nominal size, then a reduction down to 0,76 while it needs
 * more than two, then down to 0,68, where a third line is accepted. Never
 * truncates. `measureLinesAt` lays the name out at a scale and answers its
 * line count.
 */
export function fitEpureEditorialNameScale(measureLinesAt: (scale: number) => number): { scale: number; lines: number } {
  const step = 0.01;
  let scale = 1;
  let lines = measureLinesAt(scale);
  while (lines > 2 && scale > EPURE_NAME_EXTREME_MIN) {
    scale = Math.max(EPURE_NAME_EXTREME_MIN, Math.round((scale - step) * 100) / 100);
    lines = measureLinesAt(scale);
  }
  return { scale, lines };
}

/** Applies the long-name rule to the element: `--epure-name-scale` and
 * `data-epure-name-lines`, re-measured when the text or the width changes. */
export function useEpureNameFit(ref: RefObject<HTMLElement | null>, text: string) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const run = () => {
      const measure = (scale: number) => {
        el.style.setProperty("--epure-name-scale", String(scale));
        const style = getComputedStyle(el);
        const lineHeight = parseFloat(style.lineHeight);
        const height = el.getBoundingClientRect().height;
        return lineHeight > 0 && height > 0 ? Math.max(1, Math.round(height / lineHeight)) : 1;
      };
      const fitted = fitEpureEditorialNameScale(measure);
      el.style.setProperty("--epure-name-scale", String(fitted.scale));
      el.dataset.epureNameLines = String(fitted.lines);
    };
    run();
    if (typeof ResizeObserver === "undefined") return;
    let width = el.getBoundingClientRect().width;
    const observer = new ResizeObserver(() => {
      const next = el.getBoundingClientRect().width;
      if (Math.abs(next - width) < 0.5) return;
      width = next;
      run();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, text]);
}

/** Tracking steps of a label that must stay on one line (contracts:
 * « interlettrage réduit jusqu'à tracking_min_em, puis 2 lignes »). Pure:
 * `fitsAt(tracking)` says whether the label holds on one line with that
 * tracking. Returns the tracking kept, or `null` when even the minimum
 * does not hold (the label then wraps at its nominal tracking). */
export function fitEpureLabelTracking(
  nominal: number,
  min: number,
  fitsAt: (tracking: number) => boolean,
): number | null {
  for (let tracking = nominal; tracking >= min - 1e-9; tracking = Math.round((tracking - 0.01) * 100) / 100) {
    if (fitsAt(tracking)) return tracking;
  }
  return null;
}

/** Applies `fitEpureLabelTracking` to every `[data-epure-fit-label]` under
 * `ref`, only where the style sheet opts in (`--epure-label-fit: 1`, set
 * in the rubrique's Desktop container query). Elsewhere the label keeps
 * the style sheet's own tracking. Re-runs when the width changes. */
export function useEpureLabelTracking(
  ref: RefObject<HTMLElement | null>,
  nominal: number,
  min: number,
  key: string,
  /** Centred labels: a left padding equal to the tracking re-centres the
   * text (the last letter's spacing). Left-aligned labels: none. */
  centred = true,
) {
  useLayoutEffect(() => {
    const root = ref.current;
    if (root === null) return;
    const run = () => {
      for (const label of Array.from(root.querySelectorAll<HTMLElement>("[data-epure-fit-label]"))) {
        label.style.removeProperty("letter-spacing");
        label.style.removeProperty("padding-left");
        label.style.removeProperty("white-space");
        delete label.dataset.epureTracking;
        if (getComputedStyle(label).getPropertyValue("--epure-label-fit").trim() !== "1") continue;
        const apply = (tracking: number) => {
          label.style.letterSpacing = `${tracking}em`;
          if (centred) label.style.paddingLeft = `${tracking}em`;
        };
        label.style.whiteSpace = "nowrap";
        const kept = fitEpureLabelTracking(nominal, min, (tracking) => {
          apply(tracking);
          return label.scrollWidth <= label.clientWidth + 0.5;
        });
        if (kept === null) {
          label.style.removeProperty("white-space");
          apply(nominal);
          label.dataset.epureTracking = "wrap";
        } else {
          apply(kept);
          label.dataset.epureTracking = String(kept);
        }
      }
    };
    run();
    if (typeof ResizeObserver === "undefined") return;
    let width = root.getBoundingClientRect().width;
    const observer = new ResizeObserver(() => {
      const next = root.getBoundingClientRect().width;
      if (Math.abs(next - width) < 0.5) return;
      width = next;
      run();
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [ref, nominal, min, key, centred]);
}

/**
 * Line breaks of the contracts: a hyphenated word is only broken after its
 * hyphen when it cannot stand alone on a line (« Église Saint-Pierre »
 * never becomes « Église Saint- / Pierre »). Each hyphenated word is an
 * inline block (`.keepWord` in the rubrique's style sheet: inline-block,
 * max-width 100 %, overflow-wrap anywhere): it moves to the next line as a
 * whole, and only a word wider than the line itself breaks. No glyph is
 * substituted, so the family's text is drawn with the face's own hyphen.
 */
export function renderKeepingHyphenatedWords(text: string, keepWordClassName: string): ReactNode[] {
  return text.split(/(\s+)/).map((part, index) =>
    /\p{L}-\p{L}/u.test(part) ? (
      <span key={index} className={keepWordClassName}>
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/** Dates break only AFTER the dash (« 12 septembre 1938 – » / « 3 mars
 * 2026 »), never before. */
export function dateRangeUnits(text: string): readonly string[] {
  const separator = " – ";
  const at = text.indexOf(separator);
  if (at === -1) return [text];
  return [`${text.slice(0, at)} –`, text.slice(at + separator.length)];
}
