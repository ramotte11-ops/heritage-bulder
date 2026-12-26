"use client";

import { Fragment, useRef, type CSSProperties, type ReactNode } from "react";
import type { Language } from "@/config/languages";
import type { Skin, SkinVariant } from "@/config/skins";
import type { HeroContent } from "@/types/hero";
import type { DeathNoticeContent } from "@/types/death-notice";
import type { DeathNoticePrecisionField } from "@/lib/memorial/death-notice";
import type { TranslationKey } from "@/lib/i18n/keys";
import { translate } from "@/lib/i18n/translate";
import { formatHeroDateRange } from "@/lib/memorial/format-hero-date";
import type { BandPaperTokens, EpurePaperTokens } from "@/config/epure-paper";
import { EpurePaper } from "@/components/memorial/epure/EpurePaper";
import {
  EPURE_FONT_CLASSES,
  dateRangeUnits,
  renderKeepingHyphenatedWords,
  useEpureLabelTracking,
  useEpureNameFit,
} from "@/components/memorial/epure/epure-text";

/**
 * 13-B.04 — the body of the Avis de décès laid out as ONE column of rows
 * (Mobile) and ONE row of columns (Desktop): the Épure notice of 13-L4,
 * extracted unchanged so that the cultural notices share it instead of
 * restating it. Fields, order, absent precisions, line breaks, long names
 * and the extensible paper are decided here, once; a caller only brings its
 * own look (style sheet, paper, ornaments).
 */

export interface DeathNoticeSheetProps {
  hero: HeroContent;
  deathNotice: DeathNoticeContent;
  language: Language;
  headingLevel: "page" | "section";
  testId: string;
  skin?: Skin;
  skinVariant?: SkinVariant;
  paper: EpurePaperTokens | BandPaperTokens;
  /** The caller's CSS module: same class names, its own geometry. */
  styles: Readonly<Record<string, string>>;
  geometry: CSSProperties;
  precisions: readonly { field: DeathNoticePrecisionField; picto: ReactNode }[];
  columns: (count: number) => readonly { center: number; half: number }[];
  /** Drawn under the title (Mobile Masters). */
  titleOrnament: ReactNode;
  separator: ReactNode;
  /** A layer placed on the Master itself, out of the text flow. */
  layer?: ReactNode;
  data?: Record<`data-${string}`, string | number | undefined>;
}

const LABEL_KEYS: Readonly<Record<DeathNoticePrecisionField, TranslationKey>> = {
  generalLocation: "deathNotice.blockLocation",
  familyMessage: "deathNotice.blockFamilyMessage",
  thought: "deathNotice.blockThought",
  quote: "deathNotice.blockQuote",
  other: "deathNotice.blockOther",
};

export function DeathNoticeSheet({
  hero,
  deathNotice,
  language,
  headingLevel,
  testId,
  skin,
  skinVariant,
  paper,
  styles,
  geometry,
  precisions,
  columns: columnsOf,
  titleOrnament,
  separator,
  layer,
  data,
}: DeathNoticeSheetProps) {
  const TitleTag = headingLevel === "section" ? "h2" : "h1";
  const NameTag = headingLevel === "section" ? "h3" : "h2";
  const name = hero.displayName ?? "";
  const nameRef = useRef<HTMLHeadingElement | null>(null);
  useEpureNameFit(nameRef, name);
  const precisionsRef = useRef<HTMLDivElement | null>(null);

  const dateRangeText = formatHeroDateRange(hero.birth, hero.death, language);
  const blocks = precisions.filter(({ field }) => deathNotice.precisions[field] !== null).map(
    (block) => ({ ...block, text: deathNotice.precisions[block.field] as string }),
  );
  const columns = columnsOf(blocks.length);
  const hasAnnouncement = deathNotice.announcementText !== null;
  // Desktop labels: tracking 0.16 em reduced down to 0.03 em, then two
  // centred lines (contract § 6 « label.wrap »).
  useEpureLabelTracking(precisionsRef, 0.16, 0.03, `${language}:${blocks.map((b) => b.field).join(",")}`);

  return (
    <EpurePaper
      tokens={paper}
      skin={skin}
      skinVariant={skinVariant}
      language={language}
      fontClassName={EPURE_FONT_CLASSES}
      contentClassName={styles.content}
      testId={testId}
      data={{
        "data-count": blocks.length,
        "data-announcement": hasAnnouncement ? "true" : "false",
        ...data,
      }}
    >
      <div className={styles.geometry} style={geometry}>
        {layer}
        <header className={styles.header}>
          <div className={styles.titleRow}>
            <span className={styles.titleRule} aria-hidden="true" />
            <TitleTag className={styles.title}>{translate(language, "deathNotice.previewTitle")}</TitleTag>
            <span className={styles.titleRule} aria-hidden="true" />
          </div>

          {titleOrnament}

          <NameTag ref={nameRef} className={styles.name}>
            {renderKeepingHyphenatedWords(name, styles.keepWord)}
          </NameTag>
          {dateRangeText !== null && (
            <p className={styles.dates}>
              {dateRangeUnits(dateRangeText).map((unit, index) => (
                <Fragment key={index}>
                  {/* L7-F — the space stays outside the unbreakable unit: it is
                      the only place where two full dates may break. */}
                  {index > 0 ? " " : null}
                  <span className={styles.dateUnit}>{unit}</span>
                </Fragment>
              ))}
            </p>
          )}

          {separator}

          {hasAnnouncement && (
            <p className={styles.announcement}>
              {renderKeepingHyphenatedWords(deathNotice.announcementText as string, styles.keepWord)}
            </p>
          )}
        </header>

        {blocks.length > 0 && (
          <div ref={precisionsRef} className={styles.precisions} data-count={blocks.length}>
            {blocks.map((block, index) => {
              const column = columns[index];
              return (
                <div
                  key={block.field}
                  className={styles.precision}
                  data-field={block.field}
                  data-first={index === 0 ? "" : undefined}
                  style={
                    column !== undefined
                      ? ({ "--col-center": column.center, "--col-half": column.half } as CSSProperties)
                      : undefined
                  }
                >
                  {index > 0 && <span className={styles.rowRule} data-row-rule="" aria-hidden="true" />}
                  {index > 0 && <span className={styles.columnRule} data-column-rule="" aria-hidden="true" />}
                  <div className={styles.precisionInner}>
                    {block.picto}
                    <span className={styles.bar} aria-hidden="true" />
                    <div className={styles.precisionText}>
                      <span className={styles.label} data-epure-fit-label="">
                        {translate(language, LABEL_KEYS[block.field])}
                      </span>
                      <span className={styles.underline} aria-hidden="true" />
                      <p className={styles.value}>{renderKeepingHyphenatedWords(block.text, styles.keepWord)}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </EpurePaper>
  );
}
