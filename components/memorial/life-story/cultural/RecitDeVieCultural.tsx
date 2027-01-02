"use client";

import type { CSSProperties } from "react";
import type { Language } from "@/config/languages";
import type { MemorialContent } from "@/types/memorial";
import {
  LIFE_STORY_CELLS,
  lifeStoryCulturalVars,
  type LifeStoryCell,
  type LifeStoryComposition,
  type LifeStoryInk,
} from "@/config/life-story-compositions";
import { translate } from "@/lib/i18n/translate";
import { LIFE_STORY_CHAPTER_TITLE_KEY, lifeStoryIntroduction, resolveLifeStoryContent } from "@/lib/memorial/life-story-content";
import { EpurePaper } from "@/components/memorial/epure/EpurePaper";
import { EPURE_FONT_CLASSES } from "@/components/memorial/epure/epure-text";
import { decorLayers } from "@/lib/memorial/decor/decor-layers";
import { LifeStoryChapterText } from "../LifeStoryChapterText";
import { culturalSheetDress } from "../life-story-sheet-dress";
import styles from "./RecitDeVieCultural.module.css";

/**
 * 13-B.06 — the look of a cultural Récit de vie: the content, the three
 * chapters and the reading sheet of every other Récit, on the shared
 * extensible paper, with a composition's papers, inks and ornaments.
 * Reached only through the collection's renderer (`RecitDeVieV2`,
 * `RecitDeVieEpure`), never chosen by itself.
 */

type Collection = LifeStoryComposition["collection"];

const GEOMETRY: Readonly<Record<Collection, Record<string, number>>> = {
  intemporel: lifeStoryCulturalVars("intemporel"),
  epure: lifeStoryCulturalVars("epure"),
};

/** Decoration only; a format without that cell hides it (style sheet). */
function Ornament({ name, collection, className }: { name: LifeStoryCell; collection: Collection; className: string }) {
  const cell = LIFE_STORY_CELLS[collection].mobile.indexOf(name);
  return <span className={`${styles.ornament} ${className}`} style={{ "--cell": cell } as CSSProperties} data-ornament={name} aria-hidden="true" />;
}

const inkVars = (prefix: "m" | "d", ink: LifeStoryInk) =>
  Object.fromEntries(Object.entries(ink).map(([key, value]) => [`--${prefix}-ink-${key}`, value]));

export function RecitDeVieCultural({ content, language, composition }: {
  content: MemorialContent;
  language: Language;
  composition: LifeStoryComposition;
}) {
  const { collection, ink, mobileInk = ink, sprites } = composition;
  const dress = culturalSheetDress(composition);
  const geometry = {
    ...GEOMETRY[collection],
    ...decorLayers({ "--m-sprite": `url(${sprites.mobile})`, "--d-sprite": `url(${sprites.desktop})` }),
    ...inkVars("m", mobileInk),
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
      testId="recit-de-vie-cultural"
      data={{ "data-composition": composition.id, "data-collection": collection }}
    >
      <div className={styles.geometry} style={geometry}>
        <header className={styles.header}>
          <h2 className={styles.title}>{translate(language, "recit.v2.title")}</h2>
          <p className={styles.intro}>{lifeStoryIntroduction(content, language)}</p>
          <span className={styles.separator} aria-hidden="true">
            <Ornament name="symbol" collection={collection} className={styles.symbol} />
          </span>
        </header>

        <div className={styles.chapters}>
          {resolveLifeStoryContent(content, language).map((matter, index) => {
            const title = translate(language, LIFE_STORY_CHAPTER_TITLE_KEY[matter.id]);
            return (
              <div key={matter.id} className={styles.slot}>
                {index > 0 && <hr className={styles.divider} />}
                <article className={styles.chapter} data-matter={matter.id} data-fallback={matter.isFallback}>
                  <Ornament name="swash" collection={collection} className={styles.swash} />
                  <p className={styles.number} aria-hidden="true">
                    {String(index + 1).padStart(2, "0")}
                  </p>
                  <span className={styles.rule} aria-hidden="true" />
                  <div className={styles.text}>
                    <h3 className={styles.chapterTitle}>{title}</h3>
                    <span className={styles.accent} aria-hidden="true" />
                    <LifeStoryChapterText matter={matter} title={title} language={language} dress={dress} className={styles.body} />
                  </div>
                </article>
              </div>
            );
          })}
        </div>
      </div>
    </EpurePaper>
  );
}
