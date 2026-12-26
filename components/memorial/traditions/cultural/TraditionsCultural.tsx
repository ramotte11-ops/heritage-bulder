"use client";

import type { CSSProperties } from "react";
import type { Language } from "@/config/languages";
import type { TraditionsContent, TraditionEntry } from "@/types/traditions";
import {
  TRADITIONS_CARD_SLICE,
  TRADITIONS_CELL,
  TRADITIONS_CELLS,
  traditionsCulturalVars,
  type TraditionsCell,
  type TraditionsComposition,
  type TraditionsInk,
} from "@/config/traditions-compositions";
import { translate } from "@/lib/i18n/translate";
import { normalizeLifeStoryText } from "@/lib/memorial/life-story-content";
import { lifeStoryExcerpt } from "@/lib/memorial/life-story-excerpt";
import { EpurePaper } from "@/components/memorial/epure/EpurePaper";
import { EPURE_FONT_CLASSES } from "@/components/memorial/epure/epure-text";
import { LifeStoryChapterText } from "@/components/memorial/life-story/LifeStoryChapterText";
import { compositionSheetDress } from "@/components/memorial/life-story/life-story-sheet-dress";
import styles from "./TraditionsCultural.module.css";

/**
 * 13-B.07 — the look of a cultural Traditions & repères: the data and rules
 * of the universal rubrique (one card per confirmed repère, in the family's
 * order, any number, the heading optional), on the shared extensible paper,
 * with a composition's papers, cards, inks and ornaments. Reached only
 * through the collection's renderer (`TraditionsV2`, `TraditionsEpure`).
 *
 * No picto: the hanger, children and headwear of the mock-ups were
 * demonstration elements (PO decision). A card keeps the leafy brushstroke
 * of its universe, which the text flows around.
 */

type Collection = TraditionsComposition["collection"];

const GEOMETRY: Readonly<Record<Collection, Record<string, number>>> = {
  intemporel: traditionsCulturalVars("intemporel"),
  epure: traditionsCulturalVars("epure"),
};
const CELLS = { mobile: TRADITIONS_CELLS.length, desktop: TRADITIONS_CELLS.length };
const RATIO = TRADITIONS_CELL.height / TRADITIONS_CELL.width;

/** Decoration only. */
function Ornament({ name, className }: { name: TraditionsCell; className: string }) {
  return (
    <span
      className={`${styles.ornament} ${className}`}
      style={{ "--cell": TRADITIONS_CELLS.indexOf(name) } as CSSProperties}
      data-ornament={name}
      aria-hidden="true"
    />
  );
}

const inkVars = (prefix: "m" | "d", ink: TraditionsInk) =>
  Object.fromEntries(Object.entries(ink).map(([key, value]) => [`--${prefix}-ink-${key}`, value]));

/** A text that fits keeps the family's own line breaks; a longer one is
 * measured and cut as a running text, its whole kept for the sheet. */
function matterOf({ id, text }: TraditionEntry) {
  const running = normalizeLifeStoryText(text);
  return { id, displayText: lifeStoryExcerpt(running) === null ? text : running, fullText: text };
}

export function TraditionsCultural({ traditions, language, headingLevel = "page", composition }: {
  traditions: TraditionsContent;
  language: Language;
  headingLevel?: "page" | "section";
  composition: TraditionsComposition;
}) {
  const TitleTag = headingLevel === "section" ? "h2" : "h1";
  const EntryTitleTag = headingLevel === "section" ? "h3" : "h2";
  const { collection, ink, mobileInk, sprites } = composition;
  const dress = compositionSheetDress(composition, { cells: CELLS, ratio: { mobile: RATIO, desktop: RATIO } });
  const cards = composition.collection === "intemporel" ? composition.cards : null;
  const heading = translate(language, "traditions.v2.title");
  const geometry = {
    ...GEOMETRY[collection],
    "--m-sprite": `url(${sprites.mobile})`,
    "--d-sprite": `url(${sprites.desktop})`,
    ...(cards && {
      "--m-frame": `url(${cards.mobile})`,
      "--d-frame": `url(${cards.desktop})`,
      "--slice": TRADITIONS_CARD_SLICE.canvas,
      "--slice-file": TRADITIONS_CARD_SLICE.file,
    }),
    ...inkVars("m", { ...ink, ...mobileInk }),
    ...inkVars("d", ink),
  } as CSSProperties;

  return (
    <EpurePaper
      tokens={composition.paper}
      skin={collection}
      skinVariant={composition.variant}
      language={language}
      fontClassName={EPURE_FONT_CLASSES}
      contentClassName={styles.content}
      testId="traditions-cultural"
      data={{ "data-composition": composition.id, "data-collection": collection, "data-count": traditions.entries.length }}
    >
      <div className={styles.geometry} style={geometry}>
        <header className={styles.header}>
          <p className={styles.kicker}>{translate(language, "traditions.v2.surtitle")}</p>
          <TitleTag className={styles.title}>{heading}</TitleTag>
          <span className={styles.separator} aria-hidden="true">
            <Ornament name="sprig" className={styles.sprig} />
          </span>
          <p className={styles.intro}>{translate(language, "traditions.v2.intro")}</p>
        </header>

        {traditions.entries.length > 0 && (
          <ul className={styles.cards}>
            {traditions.entries.map((entry) => {
              const matter = matterOf(entry);
              return (
                <li key={entry.id} className={styles.card} data-entry={entry.id} data-titled={entry.title !== null}>
                  <div className={styles.body}>
                    <Ornament name="leaf" className={styles.leaf} />
                    {entry.title !== null && (
                      <>
                        <EntryTitleTag className={styles.label}>{entry.title}</EntryTitleTag>
                        <span className={styles.underline} aria-hidden="true" />
                      </>
                    )}
                    <LifeStoryChapterText
                      matter={matter}
                      title={entry.title ?? heading}
                      about={entry.title ?? lifeStoryExcerpt(matter.displayText, 40) ?? heading}
                      language={language}
                      dress={dress}
                      className={styles.text}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <footer className={styles.footer}>
          <span className={`${styles.separator} ${styles.foot}`} aria-hidden="true">
            <Ornament name="symbol" className={styles.symbol} />
          </span>
          <p className={styles.closing}>{translate(language, "traditions.v2.closing")}</p>
        </footer>
      </div>
    </EpurePaper>
  );
}
