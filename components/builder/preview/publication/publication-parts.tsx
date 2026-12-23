"use client";

import { useEffect, type ReactNode } from "react";
import type { Language } from "@/config/languages";
import type { SectionId } from "@/config/sections";
import { translate } from "@/lib/i18n/translate";
import type { TranslationKey } from "@/lib/i18n/keys";
import { formatHeroDateRange } from "@/lib/memorial/format-hero-date";
import type { PublicationRecap, PublicationRecapPortrait } from "@/lib/memorial/publication-recap";
import styles from "./publication.module.css";

/**
 * 05-R2-B — « La dernière page » : les pièces communes aux surfaces de
 * publication du Builder (scène, ornements), fidèles aux
 * compositions validées (05-R2-A, docs/validation/05-r2a-derniere-page).
 * Affichage seulement : aucune donnée n'est lue ni envoyée ici.
 */

// Server-safe: also imported by Server Components (see publication-surface.ts).
import { surfaceClass } from "./publication-surface";
export { PUBLICATION_FONTS, surfaceClass } from "./publication-surface";

/** Signature de marque, identique dans les trois langues (comme les Offrandes). */
const LOCKUP = { heritage: "HERITAGE", subtitle: "Hommage intemporel" } as const;

const SECTION_LABEL_KEYS: Partial<Record<SectionId, TranslationKey>> = {
  hero: "publish.recapHero",
  deathNotice: "visibility.section.deathNotice",
  story: "visibility.section.story",
  ceremony: "visibility.section.ceremony",
  traditions: "visibility.section.traditions",
  gallery: "visibility.section.gallery",
  testimonials: "visibility.section.testimonials",
  condolences: "visibility.section.condolences",
  video: "visibility.section.video",
  memoryMessage: "visibility.section.memoryMessage",
  symbolicOfferings: "visibility.section.symbolicOfferings",
};

export function sectionLabel(language: Language, sectionId: SectionId): string | null {
  const key = SECTION_LABEL_KEYS[sectionId];
  return key === undefined ? null : translate(language, key);
}

export function portraitDates(portrait: PublicationRecapPortrait | null, language: Language): string | null {
  return portrait === null ? null : formatHeroDateRange(portrait.birth, portrait.death, language);
}

function focalPosition(portrait: PublicationRecapPortrait): string | undefined {
  return portrait.focal === null ? undefined : `${portrait.focal.x * 100}% ${portrait.focal.y * 100}%`;
}

export function Fleuron({ className }: { className?: string }) {
  return (
    <span className={`${styles.fleuron} ${className ?? ""}`} aria-hidden="true">
      <span className={styles.fleuronLine} />
      <svg viewBox="0 0 40 12" width="40" height="12">
        <path d="M20 1.5 L23.5 6 L20 10.5 L16.5 6 Z" fill="currentColor" opacity="0.9" />
        <circle cx="9" cy="6" r="1.3" fill="currentColor" opacity="0.7" />
        <circle cx="31" cy="6" r="1.3" fill="currentColor" opacity="0.7" />
      </svg>
      <span className={styles.fleuronLine} />
    </span>
  );
}

export function LockGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" className={styles.glyph}>
      <rect x="3.25" y="7" width="9.5" height="7" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" fill="none" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

export function OpenGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" className={styles.glyph}>
      <path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8Z" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="8" cy="8" r="2" fill="currentColor" />
    </svg>
  );
}

export function MailGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className={styles.glyph}>
      <rect x="3" y="5.5" width="18" height="13" rx="2" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path d="M3.8 7l8.2 6 8.2-6" fill="none" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

export function Seal() {
  return (
    <span className={styles.seal} aria-hidden="true">
      <svg viewBox="0 0 24 24" width="30" height="30">
        <path d="M6.5 12.5l3.6 3.4 7.4-8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Scène de publication (récapitulatif, vérification)                  */
/* ------------------------------------------------------------------ */

/**
 * Une scène large sur Desktop, une page plein écran sur Mobile ; l'hommage
 * reste derrière, voilé. La page ne défile plus tant qu'elle est ouverte.
 */
export function PublicationStage({
  language,
  recap,
  step,
  labelledBy,
  children,
  footer,
}: {
  language: Language;
  recap: PublicationRecap;
  step: "offer" | "recap" | "verify";
  labelledBy: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const portrait = recap.portrait;
  const dates = portraitDates(portrait, language);
  return (
    <div className={surfaceClass()} data-ambiance={recap.ambiance}>
      <div className={styles.scrim} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby="publication-stage-body"
        className={styles.stage}
        data-step={step}
      >
        <header className={styles.stageHeader}>
          <div className={styles.identity}>
            {portrait?.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- owner-only signed URL, never optimized
              <img src={portrait.photoUrl} alt="" className={styles.identityPhoto} style={{ objectPosition: focalPosition(portrait) }} />
            ) : null}
            <div>
              <p className={styles.identityName}>{portrait?.name ?? translate(language, "publish.stageLabel")}</p>
              {dates ? <p className={styles.identityDates}>{dates}</p> : null}
            </div>
          </div>
          <p className={styles.lockup} aria-hidden="true">
            <span>{LOCKUP.heritage}</span>
            <small>{LOCKUP.subtitle}</small>
          </p>
        </header>
        <div className={styles.stageBody} id="publication-stage-body">
          {children}
        </div>
        <footer className={styles.actionBar}>{footer}</footer>
      </div>
    </div>
  );
}

export function StageIntro({ eyebrow, title, lede, titleId }: { eyebrow: string; title: string; lede: string; titleId: string }) {
  return (
    <div className={styles.stageIntro}>
      <p className={styles.eyebrow}>{eyebrow}</p>
      <h2 id={titleId} className={styles.stageTitle}>
        {title}
      </h2>
      <p className={styles.stageLede}>{lede}</p>
    </div>
  );
}
