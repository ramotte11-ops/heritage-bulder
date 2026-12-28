"use client";

import { useRef, type CSSProperties, type ReactNode } from "react";
import type { Language } from "@/config/languages";
import type { Skin, SkinVariant } from "@/config/skins";
import type { BandPaperTokens, EpurePaperTokens } from "@/config/epure-paper";
import type { CeremonyContent } from "@/types/ceremony";
import { translate } from "@/lib/i18n/translate";
import { formatCeremonyDate } from "@/lib/memorial/format-ceremony-datetime";
import { ceremonyMapUrl, formatCeremonyClock } from "@/components/memorial/ceremony/v2/format";
import { EpurePaper } from "@/components/memorial/epure/EpurePaper";
import { EPURE_FONT_CLASSES, useEpureLabelTracking } from "@/components/memorial/epure/epure-text";

/**
 * 13-B.05 — one Cérémonie sheet: the DOM, the texts, the four cartouches and
 * their rules of presence, written once for `CeremonyEpure` (from which it
 * was extracted unchanged) and the cultural compositions. A look brings its
 * style sheet, its paper, its geometry and its ornaments; it never decides
 * which fields exist.
 */

/** The Avis V1.0 heart (shared Épure resource), terracotta outline. */
export function CeremonyHeart({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="389 13 122 119" aria-hidden="true" focusable="false">
      <path
        d="M450 132 C442 119 389 88 389 52 C389 25 421 13 450 43 C479 13 511 25 511 52 C511 88 458 119 450 132 Z"
        fill="none"
        stroke="currentColor"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export type CeremonyCard = "dateTime" | "place" | "programme" | "practical";

export interface CeremonySheetProps {
  ceremony: CeremonyContent;
  language: Language;
  headingLevel?: "page" | "section";
  testId: string;
  skin?: Skin;
  skinVariant?: SkinVariant;
  paper: EpurePaperTokens | BandPaperTokens;
  styles: Readonly<Record<string, string>>;
  geometry: CSSProperties;
  cardClassName: (card: CeremonyCard) => string;
  cardStyle: (card: CeremonyCard) => CSSProperties;
  /** Ornaments, all `aria-hidden`. */
  picto: (card: CeremonyCard) => ReactNode;
  placeMark?: ReactNode;
  sprig: (after: "time" | "date") => ReactNode;
  separator: ReactNode;
  /** A label holds one line where the style sheet asks for it
   * (`--epure-label-fit`): tracking reduced from `nominal` to `min`, then
   * two lines. */
  labelTracking: { nominal: number; min: number };
  data?: Record<`data-${string}`, string | number | undefined>;
}

export function CeremonySheet({
  ceremony,
  language,
  headingLevel = "page",
  testId,
  skin,
  skinVariant,
  paper,
  styles,
  geometry,
  cardClassName,
  cardStyle,
  picto,
  placeMark = null,
  sprig,
  separator,
  labelTracking,
  data,
}: CeremonySheetProps) {
  const TitleTag = headingLevel === "section" ? "h2" : "h1";
  const CardTitleTag = headingLevel === "section" ? "h3" : "h2";

  const programme = ceremony.programme ?? [];
  const hasDateTime = ceremony.date !== null || ceremony.time !== null;
  const hasPlace = ceremony.venueName !== null || ceremony.address !== null;
  const hasPractical = ceremony.access !== null || ceremony.note !== null;
  const timedProgramme = programme.some((moment) => moment.time !== null);
  const cardCount = Number(hasDateTime) + Number(hasPlace) + Number(programme.length > 0) + Number(hasPractical);
  const cardsRef = useRef<HTMLDivElement | null>(null);
  useEpureLabelTracking(cardsRef, labelTracking.nominal, labelTracking.min, `${language}:${cardCount}`, false);

  const label = (card: CeremonyCard, text: string) => (
    <>
      <CardTitleTag className={styles.label} data-card-label={card} data-epure-fit-label="">
        {text}
      </CardTitleTag>
      <span className={styles.underline} aria-hidden="true" />
    </>
  );

  return (
    <EpurePaper
      tokens={paper}
      skin={skin}
      skinVariant={skinVariant}
      language={language}
      fontClassName={EPURE_FONT_CLASSES}
      contentClassName={styles.content}
      testId={testId}
      data={{ "data-count": cardCount, ...data }}
    >
      <div className={styles.geometry} style={geometry}>
        <header className={styles.header}>
          <div className={styles.kickerRow}>
            <span className={styles.kickerRule} aria-hidden="true" />
            <p className={styles.kicker}>{translate(language, "ceremony.v2.surtitle")}</p>
            <span className={styles.kickerRule} aria-hidden="true" />
          </div>
          <TitleTag className={styles.title}>{translate(language, "ceremony.sectionTitle")}</TitleTag>
          <p className={styles.intro}>{translate(language, "ceremony.v2.intro")}</p>
        </header>

        {cardCount > 0 && (
          <div ref={cardsRef} className={styles.cards} data-count={cardCount}>
            {hasDateTime && (
              <article className={cardClassName("dateTime")} data-card="dateTime" style={cardStyle("dateTime")}>
                {picto("dateTime")}
                <span className={styles.divider} aria-hidden="true" />
                <div className={styles.body}>
                  {label("dateTime", translate(language, "ceremony.zoneDateTime"))}
                  {ceremony.date !== null && (
                    <p className={styles.date}>
                      <time dateTime={ceremony.date}>{formatCeremonyDate(ceremony.date, language)}</time>
                    </p>
                  )}
                  {ceremony.time !== null && (
                    <p className={styles.time} data-alone={ceremony.date === null ? "" : undefined}>
                      <time dateTime={ceremony.time}>{formatCeremonyClock(ceremony.time, language)}</time>
                    </p>
                  )}
                  {sprig(ceremony.time !== null ? "time" : "date")}
                </div>
              </article>
            )}

            {hasPlace && (
              <article className={cardClassName("place")} data-card="place" style={cardStyle("place")}>
                {picto("place")}
                <span className={styles.divider} aria-hidden="true" />
                <div className={styles.body}>
                  {placeMark}
                  {label("place", translate(language, "ceremony.zonePlace"))}
                  <div className={styles.placeText} data-link={ceremony.address !== null ? "" : undefined}>
                    {ceremony.venueName !== null && <p className={styles.value}>{ceremony.venueName}</p>}
                    {ceremony.address !== null && <p className={`${styles.value} ${styles.keepLines}`}>{ceremony.address}</p>}
                  </div>
                  {ceremony.address !== null && (
                    <a
                      className={styles.mapLink}
                      href={ceremonyMapUrl(ceremony.venueName, ceremony.address)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <span className={styles.mapLinkText}>{translate(language, "ceremony.v2.mapLink")}</span>
                      <svg className={styles.mapLinkArrow} viewBox="0 0 24 14" aria-hidden="true" focusable="false">
                        <path
                          d="M1 7 H22 M16 1.5 L22.5 7 L16 12.5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </a>
                  )}
                </div>
              </article>
            )}

            {programme.length > 0 && (
              <article className={cardClassName("programme")} data-card="programme" style={cardStyle("programme")}>
                {picto("programme")}
                <span className={styles.divider} aria-hidden="true" />
                <div className={styles.body}>
                  {label("programme", translate(language, "ceremony.v2.programme"))}
                  <ol className={styles.timeline} data-timed={timedProgramme ? "true" : "false"} data-count={programme.length}>
                    {programme.map((moment) => (
                      <li
                        key={moment.id}
                        className={styles.moment}
                        data-moment={moment.id}
                        data-note={moment.detail !== null ? "" : undefined}
                      >
                        <span className={styles.dot} aria-hidden="true" />
                        {timedProgramme && (
                          <span className={styles.momentTime}>
                            {moment.time !== null && (
                              <time dateTime={moment.time}>{formatCeremonyClock(moment.time, language)}</time>
                            )}
                          </span>
                        )}
                        <span className={styles.momentText}>
                          <span className={styles.momentLabel}>{moment.label}</span>
                          {moment.detail !== null && <span className={styles.momentNote}>{moment.detail}</span>}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              </article>
            )}

            {hasPractical && (
              <article className={cardClassName("practical")} data-card="practical" style={cardStyle("practical")}>
                {picto("practical")}
                <span className={styles.divider} aria-hidden="true" />
                <div className={styles.body}>
                  {label("practical", translate(language, "ceremony.zonePractical"))}
                  <div className={styles.practicalText}>
                    {ceremony.access !== null && <p className={styles.practical}>{ceremony.access}</p>}
                    {ceremony.note !== null && <p className={styles.practical}>{ceremony.note}</p>}
                  </div>
                </div>
              </article>
            )}
          </div>
        )}

        <footer className={styles.footer}>
          <div className={styles.footerOrnament} aria-hidden="true">
            <span className={styles.footerRule} />
            {separator}
            <span className={styles.footerRule} />
          </div>
          <p className={styles.closing}>{translate(language, "ceremony.v2.closing")}</p>
        </footer>
      </div>
    </EpurePaper>
  );
}
