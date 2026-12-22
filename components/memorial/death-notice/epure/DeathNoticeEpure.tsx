"use client";

import { Fragment, useRef, type CSSProperties } from "react";
import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import type { HeroContent } from "@/types/hero";
import type { DeathNoticeContent } from "@/types/death-notice";
import type { DeathNoticePrecisionField } from "@/lib/memorial/death-notice";
import type { TranslationKey } from "@/lib/i18n/keys";
import { translate } from "@/lib/i18n/translate";
import { formatHeroDateRange } from "@/lib/memorial/format-hero-date";
import {
  DEATH_NOTICE_EPURE_GEOMETRY as G,
  DEATH_NOTICE_EPURE_PAPER,
  DEATH_NOTICE_EPURE_PRECISIONS,
  DEATH_NOTICE_EPURE_SPRIG_SRC,
  deathNoticeEpureColumns,
} from "@/config/death-notice-epure-tokens";
import { EpurePaper } from "@/components/memorial/epure/EpurePaper";
import {
  EPURE_FONT_CLASSES,
  dateRangeUnits,
  renderKeepingHyphenatedWords,
  useEpureLabelTracking,
  useEpureNameFit,
} from "@/components/memorial/epure/epure-text";
import styles from "./DeathNoticeEpure.module.css";

/**
 * 13-L4 — Avis de décès Épure Light (package 13-C06, validated Masters).
 *
 * Exactly the data contract of the Intemporel V2 notice (same props, same
 * adapter read): name and dates from the Hero (`formatHeroDateRange`),
 * announcement and the five optional precisions of the Avis, title and
 * labels through i18n. The family's texts are drawn as written — no
 * quotation marks added; an absent precision disappears without leaving
 * room; rules only between rows (Mobile) or columns (Desktop) really
 * drawn. `skinVariant` is accepted for the shared contract and ignored:
 * Épure is Light only (a stored `dark` renders Épure Light).
 */

export interface DeathNoticeEpureProps {
  hero: HeroContent;
  deathNotice: DeathNoticeContent;
  language: Language;
  skinVariant: SkinVariant;
  headingLevel?: "page" | "section";
}

const LABEL_KEYS: Readonly<Record<DeathNoticePrecisionField, TranslationKey>> = {
  generalLocation: "deathNotice.blockLocation",
  familyMessage: "deathNotice.blockFamilyMessage",
  thought: "deathNotice.blockThought",
  quote: "deathNotice.blockQuote",
  other: "deathNotice.blockOther",
};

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

export function DeathNoticeEpure({ hero, deathNotice, language, headingLevel = "page" }: DeathNoticeEpureProps) {
  const TitleTag = headingLevel === "section" ? "h2" : "h1";
  const NameTag = headingLevel === "section" ? "h3" : "h2";
  const name = hero.displayName ?? "";
  const nameRef = useRef<HTMLHeadingElement | null>(null);
  useEpureNameFit(nameRef, name);
  const precisionsRef = useRef<HTMLDivElement | null>(null);

  const dateRangeText = formatHeroDateRange(hero.birth, hero.death, language);
  const blocks = DEATH_NOTICE_EPURE_PRECISIONS.filter(({ field }) => deathNotice.precisions[field] !== null).map(
    (block) => ({ ...block, text: deathNotice.precisions[block.field] as string }),
  );
  const columns = deathNoticeEpureColumns(blocks.length);
  const hasAnnouncement = deathNotice.announcementText !== null;
  // Desktop labels: tracking 0.16 em reduced down to 0.03 em, then two
  // centred lines (contract § 6 « label.wrap »).
  useEpureLabelTracking(precisionsRef, 0.16, 0.03, `${language}:${blocks.map((b) => b.field).join(",")}`);

  return (
    <EpurePaper
      tokens={DEATH_NOTICE_EPURE_PAPER}
      language={language}
      fontClassName={EPURE_FONT_CLASSES}
      contentClassName={styles.content}
      testId="death-notice-epure"
      data={{
        "data-count": blocks.length,
        "data-announcement": hasAnnouncement ? "true" : "false",
      }}
    >
      <div className={styles.geometry} style={GEOMETRY_VARS}>
        <header className={styles.header}>
          <div className={styles.titleRow}>
            <span className={styles.titleRule} aria-hidden="true" />
            <TitleTag className={styles.title}>{translate(language, "deathNotice.previewTitle")}</TitleTag>
            <span className={styles.titleRule} aria-hidden="true" />
          </div>

          {/* Mobile only, like the Master. */}
          {/* eslint-disable-next-line @next/next/no-img-element -- decorative Studio ornament, fixed size */}
          <img className={styles.sprig} src={DEATH_NOTICE_EPURE_SPRIG_SRC} alt="" aria-hidden="true" width={211} height={98} decoding="async" />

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

          <Separator />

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
                    {/* eslint-disable-next-line @next/next/no-img-element -- decorative Studio picto, fixed box */}
                    <img className={styles.picto} src={block.picto} alt="" aria-hidden="true" width={120} height={112} decoding="async" />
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

/** The heart separator of the Masters (same Bézier as the Hero), one per
 * format; colours through `--epure-separator-*`. */
function Separator() {
  return (
    <>
      <svg className={`${styles.separator} ${styles.separatorMobile}`} viewBox="231 529.5 477 44" aria-hidden="true" focusable="false">
        <g fill="none" strokeLinejoin="round">
          <path d="M232 550.5 H417" stroke="var(--epure-separator-rule, #012126)" strokeWidth="2.2" />
          <path d="M523 550.5 H707" stroke="var(--epure-separator-rule, #012126)" strokeWidth="2.2" />
          <path
            d="M471 571.49 C468.31 567.12 450.5 556.7 450.5 544.61 C450.5 535.53 461.25 531.5 471 541.58 C480.75 531.5 491.5 535.53 491.5 544.61 C491.5 556.7 473.69 567.12 471 571.49Z"
            stroke="var(--epure-separator-heart, #D3583B)"
            strokeWidth="2.2"
          />
        </g>
      </svg>
      <svg className={`${styles.separator} ${styles.separatorDesktop}`} viewBox="611 326.5 448 48.9" aria-hidden="true" focusable="false">
        <g fill="none" strokeLinejoin="round">
          <path d="M612 350 H788" stroke="var(--epure-separator-rule, #012126)" strokeWidth="2" />
          <path d="M881 350 H1058" stroke="var(--epure-separator-rule, #012126)" strokeWidth="2" />
          <path
            d="M834.5 373.37 C831.48 368.47 811.5 356.78 811.5 343.2 C811.5 333.02 823.57 328.5 834.5 339.81 C845.43 328.5 857.5 333.02 857.5 343.2 C857.5 356.78 837.52 368.47 834.5 373.37Z"
            stroke="var(--epure-separator-heart, #D3583B)"
            strokeWidth="2.4"
          />
        </g>
      </svg>
    </>
  );
}
