import type { Language } from "@/config/languages";
import { Skeleton } from "@/components/feedback/Skeleton";
import { WaitingLine } from "@/components/feedback/WaitingLine";
import { translate } from "@/lib/i18n/translate";
import styles from "./PreviewLoading.module.css";

/**
 * « Voir l'aperçu » — the wait between the click and the opened Preview
 * (autosave drain + server read + assembly), shown by
 * `BuilderPreviewHost` for exactly as long as that real work lasts: no
 * minimum duration, no delay before it appears.
 *
 * UX-D2 — the silhouette of a tribute's first screen (a portrait, a name,
 * two dates) over a fine indeterminate line. Under `prefers-reduced-motion`
 * everything is still; the sentence says it all.
 */
export function PreviewLoading({ language }: { language: Language }) {
  return (
    <div className={styles.veil} data-preview-loading="">
      <div className={styles.card}>
        <Skeleton className={styles.portrait} />
        <Skeleton className={styles.name} />
        <Skeleton className={styles.dates} />
        <p className={styles.text} role="status" aria-live="polite">
          {translate(language, "preview.loading")}
        </p>
        <WaitingLine className={styles.line} />
      </div>
    </div>
  );
}
