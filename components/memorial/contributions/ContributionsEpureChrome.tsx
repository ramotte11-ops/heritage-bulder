"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { Box } from "@/config/contributions-master-measurements";
import { CONTRIBUTIONS_EPURE_CHROME, CONTRIBUTIONS_EPURE_FILES as FILES, CONTRIBUTIONS_EPURE_INK as INK, type EpureChrome, type EpureLine } from "@/config/contributions-epure-v1";
import styles from "./ContributionsEpureChrome.module.css";
import { LeaveMessageAction } from "./LeaveMessageAction";
import { useContributionsComposition } from "./contributions-composition";

/**
 * 13-L5 — en-tête et actions de la scène Épure (jetons C09) : emblème entre
 * deux filets, titre sur une ligne (corps réduit à la largeur si besoin),
 * sous-titre, rameau entre deux filets, « Laisser un message » (pastille
 * pétrole, plume) et « Voir tous les messages » (contour). Les boutons
 * gardent les attributs du moteur (`data-action`) : le dépôt et l'Album
 * s'ouvrent exactement comme en Intemporel.
 */

const u = (v: number) => `calc(var(--u) * ${Math.round(v * 100) / 100})`;
const fromBox = (b: Box): CSSProperties => ({ left: u(b.x0), top: u(b.y0), width: u(b.x1 - b.x0), height: u(b.y1 - b.y0) });

/** Texte d'une ligne réduit à la largeur de sa boîte (jamais sous `minSize`). */
function FitText({ as: Tag, line, text, className }: { as: "h2" | "p"; line: EpureLine; text: string; className: string }) {
  const ref = useRef<HTMLElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const [factor, setFactor] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    const span = inner.current;
    if (!el || !span || line.minSize === null) return;
    const fit = () => {
      el.style.setProperty("--fit", "1");
      // Largeur de mise en page du texte (centré, il déborde des deux côtés : scrollWidth ne le dit pas).
      const natural = span.offsetWidth;
      const room = el.clientWidth;
      const f = natural > room + 0.5 && natural > 0 ? Math.max(line.minSize! / line.size, room / natural) : 1;
      el.style.removeProperty("--fit");
      setFactor(f);
    };
    fit();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(fit) : null;
    ro?.observe(el);
    let alive = true;
    document.fonts?.ready.then(() => alive && fit());
    return () => {
      alive = false;
      ro?.disconnect();
    };
  }, [line, text]);
  return (
    <Tag
      ref={ref as never}
      className={className}
      style={{ ...fromBox(line.box), fontSize: `calc(var(--u) * ${line.size} * var(--fit, ${factor}))`, lineHeight: line.lineHeight }}
      data-fit-factor={factor < 1 ? factor.toFixed(3) : undefined}
    >
      <span ref={inner}>{text}</span>
    </Tag>
  );
}

function Rules({ y, left, right, stroke, color }: { y: number; left: readonly [number, number]; right: readonly [number, number]; stroke: number; color: string }) {
  return (
    <>
      {[left, right].map(([x0, x1], i) => (
        <span key={i} className={styles.rule} style={{ left: u(x0), width: u(x1 - x0), top: u(y - stroke / 2), height: `max(1px, ${u(stroke)})`, background: color }} aria-hidden="true" />
      ))}
    </>
  );
}

export function EpureHeader({ chrome, title, subtitle }: { chrome: EpureChrome; title: string; subtitle: string }) {
  // 13-B.12 — identité culturelle : aucune marque. En Mobile, le rameau de
  // l'univers prend la place de l'emblème ; en Desktop, rien (décision PO).
  const composition = useContributionsComposition();
  const desktop = chrome === CONTRIBUTIONS_EPURE_CHROME.desktop;
  const ground = composition?.[desktop ? "desktop" : "mobile"];
  return (
    <>
      {ground && desktop ? null : (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- ornement statique de la scène */}
          <img className={styles.ornament} src={ground?.sprig ?? FILES.emblem} alt="" style={fromBox(chrome.emblem)} />
          <Rules {...chrome.emblemRules} color={ground?.rule ?? INK.rule} />
        </>
      )}
      <FitText as="h2" line={chrome.title} text={title} className={styles.title} />
      {chrome.subtitle.minSize !== null ? (
        <FitText as="p" line={chrome.subtitle} text={subtitle} className={`${styles.subtitle} ${chrome.subtitle.italic ? styles.italic : ""}`} />
      ) : (
        <p className={`${styles.subtitle} ${styles.wrap}${ground ? ` ${styles.italic}` : ""}`} style={{ ...fromBox(chrome.subtitle.box), fontSize: u(chrome.subtitle.size), lineHeight: chrome.subtitle.lineHeight }}>
          {subtitle}
        </p>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element -- ornement statique */}
      <img className={styles.ornament} src={ground?.sprig ?? FILES.dividerSprig} alt="" style={fromBox(chrome.divider.box)} />
      <Rules y={chrome.divider.y} left={chrome.divider.left} right={chrome.divider.right} stroke={chrome.divider.stroke} color={ground?.rule ?? INK.ruleSoft} />
    </>
  );
}

export function EpureActions({
  chrome,
  viewAll,
  labels,
  onViewAll,
}: {
  chrome: EpureChrome;
  viewAll: boolean;
  labels: { leaveMessage: string; viewAll: string };
  onViewAll?: (trigger: HTMLElement) => void;
}) {
  const leave = viewAll ? chrome.leave : chrome.leaveAlone;
  return (
    <>
      <LeaveMessageAction className={styles.primary} style={{ ...fromBox(leave), fontSize: u(chrome.buttonText) }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- pictogramme statique du bouton */}
        <img className={styles.quill} src={FILES.quill} alt="" />
        <span>{labels.leaveMessage}</span>
      </LeaveMessageAction>
      {viewAll ? (
        <button
          type="button"
          className={styles.secondary}
          style={{ ...fromBox(chrome.viewAll), fontSize: u(chrome.buttonText) }}
          data-action="view-all"
          onClick={onViewAll ? (e) => onViewAll(e.currentTarget) : undefined}
        >
          <span>{labels.viewAll}</span>
          <span aria-hidden="true">→</span>
        </button>
      ) : null}
    </>
  );
}
