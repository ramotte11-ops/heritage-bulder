"use client";

import type { CSSProperties } from "react";
import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import type { MemorialContent } from "@/types/memorial";
import { translate } from "@/lib/i18n/translate";
import { LIFE_STORY_CHAPTER_TITLE_KEY, lifeStoryIntroduction, resolveLifeStoryContent } from "@/lib/memorial/life-story-content";
import { RECIT_EPURE_GEOMETRY as G, RECIT_EPURE_PAPER } from "@/config/recit-de-vie-epure-tokens";
import { EpurePaper } from "@/components/memorial/epure/EpurePaper";
import { EPURE_FONT_CLASSES } from "@/components/memorial/epure/epure-text";
import type { LifeStoryComposition } from "@/config/life-story-compositions";
import { RecitDeVieCultural } from "../cultural/RecitDeVieCultural";
import { LifeStoryChapterText } from "../LifeStoryChapterText";
import { RECIT_EPURE_SHEET_DRESS } from "../life-story-sheet-dress";
import styles from "./RecitDeVieEpure.module.css";

/**
 * 13-L4 — Récit de vie Épure Light (package 13-C08, validated Masters).
 *
 * The functional engine is RecitDeVieV2's, unchanged: the same projected
 * content (`lifeStoryRendererContent`), the three fixed chapters a10 / a11
 * / a12 with their translated titles, each body being the family's text or
 * HERITAGE's validated fallback (`resolveLifeStoryContent`), the
 * introduction with the Hero's name or its nameless variant. Only the
 * drawing changes: the petrol-blue paper of the collection (Épure Light,
 * not a Dark variant), numbers 01 / 02 / 03, chapters stacked on Mobile
 * and in three columns on Desktop. `skinVariant` is accepted for the shared
 * contract and ignored.
 */

export interface RecitDeVieEpureProps {
  content: MemorialContent;
  language: Language;
  skinVariant: SkinVariant;
  /** 13-B.06 — a cultural Récit; without one, the universal rendering. */
  composition?: LifeStoryComposition | null;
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

export function RecitDeVieEpure({ composition, ...props }: RecitDeVieEpureProps) {
  if (composition) return <RecitDeVieCultural content={props.content} language={props.language} composition={composition} />;
  return <RecitDeVieEpureUniversal {...props} />;
}

function RecitDeVieEpureUniversal({ content, language }: Omit<RecitDeVieEpureProps, "composition">) {
  const matters = resolveLifeStoryContent(content, language);
  const intro = lifeStoryIntroduction(content, language);

  return (
    <EpurePaper
      tokens={RECIT_EPURE_PAPER}
      language={language}
      fontClassName={EPURE_FONT_CLASSES}
      contentClassName={styles.content}
      testId="recit-de-vie-epure"
    >
      <div className={styles.geometry} style={GEOMETRY_VARS}>
        <header className={styles.header}>
          <h2 className={styles.title}>{translate(language, "recit.v2.title")}</h2>
          <p className={styles.intro}>{intro}</p>
          <span className={styles.divider} aria-hidden="true" />
        </header>

        <div className={styles.chapters}>
          {matters.map((matter, index) => (
            <div key={matter.id} className={styles.chapterSlot}>
              {index > 0 && <hr className={styles.separator} />}
              <article className={styles.chapter} data-matter={matter.id} data-fallback={matter.isFallback}>
                <p className={styles.number} aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </p>
                <span className={styles.rule} aria-hidden="true" />
                <div className={styles.text}>
                  <h3 className={styles.chapterTitle}>{translate(language, LIFE_STORY_CHAPTER_TITLE_KEY[matter.id])}</h3>
                  <span className={styles.accent} aria-hidden="true" />
                  <LifeStoryChapterText
                    matter={matter}
                    title={translate(language, LIFE_STORY_CHAPTER_TITLE_KEY[matter.id])}
                    language={language}
                    dress={RECIT_EPURE_SHEET_DRESS}
                    className={styles.body}
                  />
                </div>
              </article>
            </div>
          ))}
        </div>
      </div>
    </EpurePaper>
  );
}
