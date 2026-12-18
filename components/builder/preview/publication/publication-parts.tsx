"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Language } from "@/config/languages";
import type { SectionId } from "@/config/sections";
import { cormorantGaramond, ebGaramond, ebGaramondItalic, inter, offeringsMediumSerif } from "@/components/builder/fonts";
import { translate, translateWith } from "@/lib/i18n/translate";
import type { TranslationKey } from "@/lib/i18n/keys";
import { formatHeroDateRange } from "@/lib/memorial/format-hero-date";
import { HERO_CROP_PROFILES, resolveHeroCropGeometry, type HeroCropImageSize } from "@/lib/memorial/hero-crop-geometry";
import type { PublicationRecap, PublicationRecapPortrait } from "@/lib/memorial/publication-recap";
import styles from "./publication.module.css";

/**
 * 05-R2-B — « La dernière page » : les pièces communes aux surfaces de
 * publication du Builder (invitation, scène, ornements), fidèles aux
 * compositions validées (05-R2-A, docs/validation/05-r2a-derniere-page).
 * Affichage seulement : aucune donnée n'est lue ni envoyée ici.
 */

/** Typographies de l'hommage, appliquées comme le font ses rubriques. */
export const PUBLICATION_FONTS = [cormorantGaramond, ebGaramond, ebGaramondItalic, inter, offeringsMediumSerif]
  .map((font) => font.variable)
  .join(" ");

/** Signature de marque, identique dans les trois langues (comme les Offrandes). */
const LOCKUP = { heritage: "HERITAGE", subtitle: "Hommage intemporel" } as const;

export function surfaceClass(extra?: string): string {
  return [styles.surface, PUBLICATION_FONTS, extra].filter(Boolean).join(" ");
}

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

/**
 * T2-UX (UX-08) — the portrait inside the Polaroid, framed exactly as the
 * Hero frames it: the collection's own crop window and the same geometry
 * (`resolveHeroCropGeometry`, focal point AND zoom) from the photo's real
 * dimensions, read once it has loaded. Until then — or if it never loads —
 * the focal point alone, as before. Below the cover zoom (Intemporel), the
 * freed bottom is the Polaroid's own paper, as in the Hero.
 */
function PortraitWindow({ portrait, photoUrl }: { portrait: PublicationRecapPortrait; photoUrl: string }) {
  const [size, setSize] = useState<HeroCropImageSize | null>(null);
  const image = useRef<HTMLImageElement>(null);
  const profile = HERO_CROP_PROFILES[portrait.cropProfile];
  const measure = (img: HTMLImageElement) => {
    if (img.naturalWidth > 0 && img.naturalHeight > 0) setSize({ naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight });
  };
  // A cached photo can finish loading before hydration: no `load` event then.
  useEffect(() => {
    if (image.current?.complete) measure(image.current);
  }, [photoUrl]);
  const geometry = size === null ? null : resolveHeroCropGeometry(size, portrait.crop, profile);
  return (
    <div className={styles.inviteWindow} style={{ aspectRatio: String(profile.windowRatio) }} data-portrait-crop={portrait.cropProfile}>
      {/* eslint-disable-next-line @next/next/no-img-element -- owner-only signed URL, never optimized */}
      <img
        ref={image}
        src={photoUrl}
        alt=""
        onLoad={(event) => measure(event.currentTarget)}
        className={geometry === null ? styles.invitePhotoCover : styles.invitePhotoPlaced}
        data-portrait-framed={geometry === null ? undefined : ""}
        style={
          geometry === null
            ? { objectPosition: focalPosition(portrait) }
            : {
                left: `${geometry.leftPercent}%`,
                top: `${geometry.topPercent}%`,
                width: `${geometry.widthPercent}%`,
                height: `${geometry.heightPercent}%`,
              }
        }
      />
    </div>
  );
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
/* A — Invitation à publier                                            */
/* ------------------------------------------------------------------ */

/**
 * La conclusion de l'aperçu : le portrait de la personne, « Votre hommage est
 * prêt. », une seule action. Builder seulement — jamais sur l'hommage public.
 * `children` porte l'action (ou ce qui la remplace) et les messages d'état.
 */
export function PublicationInvitation({
  language,
  recap,
  title,
  lede,
  note,
  children,
  state,
}: {
  language: Language;
  recap: PublicationRecap;
  title: string;
  lede?: string;
  note?: string;
  children?: ReactNode;
  state: string;
}) {
  const portrait = recap.portrait;
  return (
    <section
      className={surfaceClass(styles.invite)}
      data-ambiance={recap.ambiance}
      data-publication={state}
      aria-labelledby="publication-invite-title"
    >
      <div className={styles.inviteInner} data-portrait={portrait?.photoUrl ? "" : undefined}>
        {portrait?.photoUrl ? (
          <figure className={styles.inviteFrame}>
            <PortraitWindow portrait={portrait} photoUrl={portrait.photoUrl} />
          </figure>
        ) : null}
        <div className={styles.inviteText}>
          {portrait?.name ? (
            <p className={styles.eyebrow}>{translateWith(language, "publish.inviteEyebrow", { name: portrait.name })}</p>
          ) : null}
          <h2 id="publication-invite-title" className={styles.inviteTitle}>
            {title}
          </h2>
          <Fleuron className={styles.inviteFleuron} />
          {lede ? <p className={styles.inviteLede}>{lede}</p> : null}
          {children}
          {note ? <p className={styles.inviteNote}>{note}</p> : null}
        </div>
      </div>
    </section>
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
