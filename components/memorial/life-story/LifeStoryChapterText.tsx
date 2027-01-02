"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Language } from "@/config/languages";
import { translate } from "@/lib/i18n/translate";
import type { LifeStoryMatterContent } from "@/lib/memorial/life-story-content";
import { lifeStoryExcerpt } from "@/lib/memorial/life-story-excerpt";
import { bindSpaceBeforePunctuation } from "@/lib/memorial/life-story-v2-typography";
import { ReadingDialog } from "@/components/memorial/reading-dialog/ReadingDialog";
import { decorLayers } from "@/lib/memorial/decor/decor-layers";
import type { LifeStorySheetDress } from "./life-story-sheet-dress";
import styles from "./LifeStoryChapterText.module.css";

/**
 * 13-B.06 — le texte d'un chapitre du Récit, commun à toutes les collections
 * et à tous les univers.
 *
 * Jusqu'à 240 caractères, il est entier dans le Master. Au-delà
 * (`lifeStoryExcerpt`), le Master en montre le début et « Lire la suite »
 * ouvre le chapitre complet, du premier au dernier mot, dans un feuillet : la
 * fenêtre de lecture des contributions (`ReadingDialog`), habillée du papier
 * de la composition affichée (`dress`). L'hommage dessous ne défile pas, il
 * est retrouvé exactement où il était.
 */

const INHERITED_VARS = [
  "--font-heritage-ceremony-serif",
  "--font-heritage-offerings-medium",
  "--font-heritage-serif",
] as const;

function dressVars({ ground, title, text, accent, paper, symbol }: LifeStorySheetDress): CSSProperties {
  const vars: Record<string, string | number> = { "--ground": ground, "--title": title, "--text": text, "--accent": accent };
  for (const [prefix, format] of [["m", "mobile"], ["d", "desktop"]] as const) {
    const { images, sizes, repeat, blend } = paper[format];
    Object.assign(vars, { ...decorLayers({ [`--${prefix}-images`]: images }), [`--${prefix}-sizes`]: sizes, [`--${prefix}-repeat`]: repeat, [`--${prefix}-blend`]: blend });
    if (symbol) Object.assign(vars, { ...decorLayers({ [`--${prefix}-symbol`]: `url(${symbol[format]})` }), [`--${prefix}-ratio`]: symbol.ratio[format], [`--${prefix}-cells`]: symbol.cells[format] });
  }
  return vars as CSSProperties;
}

export function LifeStoryChapterText({ matter, title, about = title, language, dress, className }: {
  matter: Pick<LifeStoryMatterContent, "displayText" | "fullText"> & { id: string };
  title: string;
  /** What « Lire la suite » announces, when the title alone would not tell
   * two texts apart (an untitled repère). */
  about?: string;
  language: Language;
  dress: LifeStorySheetDress;
  /** The Master's own body text. */
  className: string;
}) {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const more = useRef<HTMLButtonElement>(null);
  const wasReading = useRef(false);
  const reading = trigger !== null;
  const excerpt = lifeStoryExcerpt(matter.displayText);
  const titleId = `life-story-${matter.id}-reading`;

  useEffect(() => {
    if (!reading && wasReading.current) more.current?.focus({ preventScroll: true });
    wasReading.current = reading;
    if (!reading) return;
    // Escape closes the reading, never the Preview underneath.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      setTrigger(null);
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
        aria-label={`${readMore} — ${about}`}
        aria-haspopup="dialog"
        onClick={(event) => setTrigger(event.currentTarget)}
        data-life-story-more={matter.id}
      >
        {readMore}
      </button>
      {trigger && (
        <ReadingDialog
          trigger={trigger}
          inherited={INHERITED_VARS}
          labelledBy={titleId}
          closeLabel={translate(language, "recit.closeReading")}
          onClose={() => setTrigger(null)}
          className={styles.reading}
          closeClassName={styles.close}
          style={dressVars(dress)}
          data={{ "data-life-story-reading": matter.id, "data-dress": dress.id, "data-collection": dress.collection }}
          lockPage
        >
          <article className={styles.sheet} lang={language}>
            <header className={styles.heading}>
              {dress.symbol && <span className={styles.symbol} aria-hidden="true" />}
              <h2 id={titleId} className={styles.title}>
                {title}
              </h2>
              <span className={styles.accent} aria-hidden="true" />
            </header>
            {/* Le texte défile dans le feuillet ; il se parcourt aussi au clavier. */}
            <div className={styles.scroller} role="region" aria-labelledby={titleId} tabIndex={0} data-life-story-scroller="">
              <p className={styles.whole}>{bindSpaceBeforePunctuation(matter.fullText)}</p>
            </div>
          </article>
        </ReadingDialog>
      )}
    </div>
  );
}
