"use client";

import { useEffect, useRef, useState } from "react";
import type { Language } from "@/config/languages";
import { translate } from "@/lib/i18n/translate";
import type { LifeStoryMatterContent } from "@/lib/memorial/life-story-content";
import { lifeStoryExcerpt } from "@/lib/memorial/life-story-excerpt";
import { bindSpaceBeforePunctuation } from "@/lib/memorial/life-story-v2-typography";
import { SecondaryPage, type SecondaryPageTone } from "@/components/memorial/secondary-page/SecondaryPage";
import styles from "./LifeStoryChapterText.module.css";

/**
 * UX-F — le texte d'un chapitre du Récit, commun à toutes les collections.
 *
 * Court, il est dans le Master. Plus long que l'extrait
 * (`lifeStoryExcerpt`), le Master en montre le début et « Voir plus » ouvre
 * le chapitre entier, avec son titre, dans la page secondaire des Albums
 * (`SecondaryPage`) : l'hommage dessous ne défile pas, il est retrouvé
 * exactement où il était.
 */
export function LifeStoryChapterText({ matter, title, language, tone, className }: {
  matter: LifeStoryMatterContent;
  title: string;
  language: Language;
  tone: SecondaryPageTone;
  /** The Master's own body text. */
  className: string;
}) {
  const [reading, setReading] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const wasReading = useRef(false);
  const excerpt = lifeStoryExcerpt(matter.displayText);
  const titleId = `life-story-${matter.id}-reading`;

  useEffect(() => {
    if (reading) back.current?.focus({ preventScroll: true });
    else if (wasReading.current) more.current?.focus({ preventScroll: true });
    wasReading.current = reading;
    if (!reading) return;
    // Escape closes the reading, never the Preview underneath.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setReading(false);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [reading]);

  if (excerpt === null) return <p className={className}>{bindSpaceBeforePunctuation(matter.displayText)}</p>;

  const readMore = translate(language, "recit.readMore");
  return (
    <div className={className} data-life-story-excerpt="">
      <p className={styles.excerpt}>{bindSpaceBeforePunctuation(excerpt)}</p>
      <button
        ref={more}
        type="button"
        className={styles.more}
        aria-label={`${readMore} — ${title}`}
        aria-haspopup="dialog"
        onClick={() => setReading(true)}
        data-life-story-more={matter.id}
      >
        {readMore}
      </button>
      {reading && (
        <SecondaryPage
          tone={tone}
          backLabel={translate(language, "memorial.backToMemorial")}
          onBack={() => setReading(false)}
          backRef={back}
          anchor={more}
          labelledBy={titleId}
          data={{ "data-life-story-reading": matter.id }}
        >
          <article className={styles.reading} data-tone={tone} lang={language}>
            <h2 id={titleId} className={styles.title}>
              {title}
            </h2>
            <p className={styles.whole}>{bindSpaceBeforePunctuation(matter.fullText)}</p>
          </article>
        </SecondaryPage>
      )}
    </div>
  );
}
