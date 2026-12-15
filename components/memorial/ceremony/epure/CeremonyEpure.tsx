"use client";

import { useRef, type CSSProperties } from "react";
import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import type { CeremonyContent } from "@/types/ceremony";
import { translate } from "@/lib/i18n/translate";
import { formatCeremonyDate } from "@/lib/memorial/format-ceremony-datetime";
import {
  CEREMONY_EPURE_GEOMETRY as G,
  CEREMONY_EPURE_PAPER,
  CEREMONY_EPURE_PICTOS,
  CEREMONY_EPURE_SPRIG,
  type CeremonyEpureCard,
} from "@/config/ceremony-epure-tokens";
import { ceremonyMapUrl, formatCeremonyClock } from "@/components/memorial/ceremony/v2/format";
import { EpurePaper } from "@/components/memorial/epure/EpurePaper";
import { EPURE_FONT_CLASSES, useEpureLabelTracking } from "@/components/memorial/epure/epure-text";
import styles from "./CeremonyEpure.module.css";

/**
 * 13-L4 — Cérémonie Épure Light (package 13-C08, validated Masters).
 *
 * The functional engine is CeremonyV2's, unchanged: the same
 * `content.ceremony`, read by the same adapter, and the same rules —
 *   - « Date et heure » exists with `date` and/or `time`;
 *   - « Lieu de la cérémonie » with `venueName` and/or `address`, the map
 *     link only with an address (OpenStreetMap search on what the family
 *     wrote, `ceremonyMapUrl`);
 *   - « Le déroulement » with at least one moment (the time column only
 *     when one moment has a time);
 *   - « Informations pratiques » with `access` and/or `note`.
 * No ghost cartouche. The family's texts are drawn as written; HERITAGE's
 * texts (kicker, title, introduction, labels, link, closing) are the V2
 * i18n keys, FR/EN/ES.
 *
 * Drawing: Mobile stacks the cartouches (date and place with the picto
 * above, centred; programme and practical with the picto on the left);
 * Desktop lays them in two columns of equal row height, the last odd one
 * centred. `skinVariant` is accepted for the shared contract and ignored:
 * Épure is Light only.
 */

export interface CeremonyEpureProps {
  ceremony: CeremonyContent;
  language: Language;
  skinVariant: SkinVariant;
  /** `"page"` → title `<h1>`, cartouches `<h2>`; `"section"` → `<h2>`, `<h3>`. */
  headingLevel?: "page" | "section";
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

function pictoVars(card: CeremonyEpureCard): CSSProperties {
  const picto = CEREMONY_EPURE_PICTOS[card];
  return { "--pw": picto.width, "--ph": picto.height } as CSSProperties;
}

/** The Avis V1.0 heart (shared Épure resource), terracotta outline. */
function Heart({ className }: { className: string }) {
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

function Picto({ card }: { card: CeremonyEpureCard }) {
  const picto = CEREMONY_EPURE_PICTOS[card];
  return (
    // eslint-disable-next-line @next/next/no-img-element -- decorative Studio picto, fixed box
    <img
      className={styles.picto}
      src={picto.src}
      alt=""
      aria-hidden="true"
      width={picto.width}
      height={picto.height}
      decoding="async"
    />
  );
}

export function CeremonyEpure({ ceremony, language, headingLevel = "page" }: CeremonyEpureProps) {
  const TitleTag = headingLevel === "section" ? "h2" : "h1";
  const CardTitleTag = headingLevel === "section" ? "h3" : "h2";

  const programme = ceremony.programme ?? [];
  const hasDateTime = ceremony.date !== null || ceremony.time !== null;
  const hasPlace = ceremony.venueName !== null || ceremony.address !== null;
  const hasPractical = ceremony.access !== null || ceremony.note !== null;
  const timedProgramme = programme.some((moment) => moment.time !== null);
  const cardCount = Number(hasDateTime) + Number(hasPlace) + Number(programme.length > 0) + Number(hasPractical);
  // Desktop labels hold one line: tracking 0.20 em reduced down to 0.08 em,
  // then two lines (the Master's harmonised capitals, contract § 3).
  const cardsRef = useRef<HTMLDivElement | null>(null);
  useEpureLabelTracking(cardsRef, 0.2, 0.08, `${language}:${cardCount}`, false);

  const label = (card: CeremonyEpureCard, text: string) => (
    <>
      <CardTitleTag className={styles.label} data-card-label={card} data-epure-fit-label="">
        {text}
      </CardTitleTag>
      <span className={styles.underline} aria-hidden="true" />
    </>
  );

  return (
    <EpurePaper
      tokens={CEREMONY_EPURE_PAPER}
      language={language}
      fontClassName={EPURE_FONT_CLASSES}
      contentClassName={styles.content}
      testId="ceremony-epure"
      data={{ "data-count": cardCount }}
    >
      <div className={styles.geometry} style={GEOMETRY_VARS}>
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
              <article className={`${styles.card} ${styles.stacked}`} data-card="dateTime" style={pictoVars("dateTime")}>
                <Picto card="dateTime" />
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
                  {/* eslint-disable-next-line @next/next/no-img-element -- decorative Studio ornament, fixed size */}
                  <img
                    className={styles.sprig}
                    src={CEREMONY_EPURE_SPRIG.src}
                    alt=""
                    aria-hidden="true"
                    width={CEREMONY_EPURE_SPRIG.width}
                    height={CEREMONY_EPURE_SPRIG.height}
                    data-after={ceremony.time !== null ? "time" : "date"}
                    decoding="async"
                  />
                </div>
              </article>
            )}

            {hasPlace && (
              <article className={`${styles.card} ${styles.stacked}`} data-card="place" style={pictoVars("place")}>
                <Picto card="place" />
                <span className={styles.divider} aria-hidden="true" />
                <div className={styles.body}>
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
              <article className={`${styles.card} ${styles.row}`} data-card="programme" style={pictoVars("programme")}>
                <Picto card="programme" />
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
              <article className={`${styles.card} ${styles.row}`} data-card="practical" style={pictoVars("practical")}>
                <Picto card="practical" />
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
            <Heart className={styles.heart} />
            <span className={styles.footerRule} />
          </div>
          <p className={styles.closing}>{translate(language, "ceremony.v2.closing")}</p>
        </footer>
      </div>
    </EpurePaper>
  );
}
