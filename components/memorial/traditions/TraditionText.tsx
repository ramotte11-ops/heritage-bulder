import type { Language } from "@/config/languages";
import type { TraditionEntry } from "@/types/traditions";
import { normalizeLifeStoryText } from "@/lib/memorial/life-story-content";
import { lifeStoryExcerpt } from "@/lib/memorial/life-story-excerpt";
import { LifeStoryChapterText } from "@/components/memorial/life-story/LifeStoryChapterText";
import type { LifeStorySheetDress } from "@/components/memorial/life-story/life-story-sheet-dress";

/** A text that fits keeps the family's own line breaks; a longer one is
 * measured and cut as a running text, its whole kept for the sheet. */
export function traditionMatter({ id, text }: TraditionEntry) {
  const running = normalizeLifeStoryText(text);
  return { id, displayText: lifeStoryExcerpt(running) === null ? text : running, fullText: text };
}

/**
 * 13-B.08 — the text of a repère in the universal rubriques: up to 240
 * characters exactly as before; beyond, its beginning and « Lire la suite »,
 * the sheet of the Récit on the paper of the rubrique (`dress`).
 */
export function TraditionText({ entry, heading, language, dress, className }: {
  entry: TraditionEntry;
  /** Title of the rubrique, for the sheet of an untitled repère. */
  heading: string;
  language: Language;
  dress: LifeStorySheetDress;
  className: string;
}) {
  const matter = traditionMatter(entry);
  if (lifeStoryExcerpt(matter.displayText) === null) return <p className={className}>{entry.text}</p>;
  return (
    <LifeStoryChapterText
      matter={matter}
      title={entry.title ?? heading}
      about={entry.title ?? lifeStoryExcerpt(matter.displayText, 40) ?? heading}
      language={language}
      dress={dress}
      className={className}
    />
  );
}
