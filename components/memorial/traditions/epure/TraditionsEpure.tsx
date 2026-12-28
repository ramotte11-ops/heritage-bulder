"use client";

import type { CSSProperties } from "react";
import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import type { TraditionsContent } from "@/types/traditions";
import { translate } from "@/lib/i18n/translate";
import {
  TRADITIONS_EPURE_GEOMETRY as G,
  TRADITIONS_EPURE_PAPER,
  TRADITIONS_EPURE_PICTO,
  TRADITIONS_EPURE_SPRIGS,
} from "@/config/traditions-epure-tokens";
import type { TraditionsComposition } from "@/config/traditions-compositions";
import { EpurePaper } from "@/components/memorial/epure/EpurePaper";
import { EPURE_FONT_CLASSES } from "@/components/memorial/epure/epure-text";
import { TraditionsCultural } from "../cultural/TraditionsCultural";
import { TRADITIONS_EPURE_SHEET_DRESS } from "../traditions-sheet-dress";
import { TraditionText } from "../TraditionText";
import styles from "./TraditionsEpure.module.css";

/**
 * 13-L4 — Traditions & repères Épure Light (package 13-C08, validated
 * Masters).
 *
 * The functional engine is TraditionsV2's, unchanged: the family's
 * confirmed repères (`content.traditions.entries`, read by the same
 * adapter), in their order, any number, each card as tall as its text
 * (13-B.08: beyond 240 characters its beginning and « Lire la suite »),
 * the heading optional; titles and texts are never touched (the heading
 * is drawn in capitals by the style sheet only). One generic medallion for
 * every repère. Mobile: full-width cards; Desktop: two columns of equal row
 * height, the last odd card centred. `skinVariant` is accepted for the
 * shared contract and ignored: Épure is Light only.
 */

export interface TraditionsEpureProps {
  traditions: TraditionsContent;
  language: Language;
  skinVariant: SkinVariant;
  /** `"page"` → title `<h1>`, repères `<h2>`; `"section"` → `<h2>`, `<h3>`. */
  headingLevel?: "page" | "section";
  /** 13-B.07 — the cultural declination of the memorial's identity; absent:
   * the universal rubrique, exactly as before. */
  composition?: TraditionsComposition | null;
}

function geometryVars(): CSSProperties {
  const vars: Record<string, number> = {};
  for (const [format, prefix] of [
    ["mobile", "m"],
    ["desktop", "d"],
  ] as const) {
    for (const [key, value] of Object.entries(G[format])) {
      if (typeof value === "number") vars[`--${prefix}-${key}`] = value;
    }
  }
  return vars as CSSProperties;
}

const GEOMETRY_VARS = geometryVars();

function Sprig({ kind, className }: { kind: keyof typeof TRADITIONS_EPURE_SPRIGS; className: string }) {
  const sprig = TRADITIONS_EPURE_SPRIGS[kind];
  return (
    // eslint-disable-next-line @next/next/no-img-element -- decorative Studio ornament, fixed size
    <img className={className} src={sprig.src} alt="" aria-hidden="true" width={sprig.width} height={sprig.height} decoding="async" />
  );
}

export function TraditionsEpure({ composition, ...props }: TraditionsEpureProps) {
  if (composition) return <TraditionsCultural {...props} composition={composition} />;
  return <TraditionsEpureUniversal {...props} />;
}

function TraditionsEpureUniversal({ traditions, language, headingLevel = "page" }: Omit<TraditionsEpureProps, "composition">) {
  const TitleTag = headingLevel === "section" ? "h2" : "h1";
  const EntryTitleTag = headingLevel === "section" ? "h3" : "h2";
  const entries = traditions.entries;

  return (
    <EpurePaper
      tokens={TRADITIONS_EPURE_PAPER}
      language={language}
      fontClassName={EPURE_FONT_CLASSES}
      contentClassName={styles.content}
      testId="traditions-epure"
      data={{ "data-count": entries.length }}
    >
      <div className={styles.geometry} style={GEOMETRY_VARS}>
        <header className={styles.header}>
          <div className={styles.kickerRow}>
            <span className={styles.kickerRule} aria-hidden="true" />
            <p className={styles.kicker}>{translate(language, "traditions.v2.surtitle")}</p>
            <span className={styles.kickerRule} aria-hidden="true" />
          </div>
          <span className={styles.kickerAccent} aria-hidden="true" />
          <TitleTag className={styles.title}>{translate(language, "traditions.v2.title")}</TitleTag>
          <div className={styles.separator} aria-hidden="true">
            <span className={styles.separatorRule} />
            <Sprig kind="separator" className={styles.separatorSprig} />
            <span className={styles.separatorRule} />
          </div>
          <p className={styles.intro}>{translate(language, "traditions.v2.intro")}</p>
        </header>

        {entries.length > 0 && (
          <ul className={styles.entries} data-count={entries.length}>
            {entries.map((entry) => (
              <li key={entry.id} className={styles.entry} data-entry={entry.id} data-titled={entry.title !== null}>
                {/* eslint-disable-next-line @next/next/no-img-element -- decorative Studio medallion, fixed box */}
                <img
                  className={styles.picto}
                  src={TRADITIONS_EPURE_PICTO.src}
                  alt=""
                  aria-hidden="true"
                  width={TRADITIONS_EPURE_PICTO.width}
                  height={TRADITIONS_EPURE_PICTO.height}
                  decoding="async"
                />
                <span className={styles.divider} aria-hidden="true" />
                <div className={styles.entryText}>
                  {entry.title !== null && (
                    <>
                      <EntryTitleTag className={styles.entryTitle}>{entry.title}</EntryTitleTag>
                      <span className={styles.underline} aria-hidden="true" />
                    </>
                  )}
                  <TraditionText entry={entry} heading={translate(language, "traditions.v2.title")} language={language} dress={TRADITIONS_EPURE_SHEET_DRESS} className={styles.entryBody} />
                </div>
              </li>
            ))}
          </ul>
        )}

        <footer className={styles.footer}>
          <div className={styles.footerOrnament} aria-hidden="true">
            <span className={styles.footerRule} />
            <Sprig kind="foot" className={styles.footerSprig} />
            <span className={styles.footerRule} />
          </div>
          <p className={styles.closing}>{translate(language, "traditions.v2.closing")}</p>
        </footer>
      </div>
    </EpurePaper>
  );
}
