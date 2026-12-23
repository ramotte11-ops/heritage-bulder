import { BuilderChrome } from "@/components/builder/BuilderChrome";
import { PendingActionLabel } from "@/components/builder/PendingActionLabel";
import { inter, playfairDisplay } from "@/components/builder/fonts";
import screenStyles from "@/components/builder/BuilderScreen.module.css";
import { Skeleton } from "@/components/feedback/Skeleton";
import styles from "./BuilderOpening.module.css";

/**
 * The Builder's one opening screen: the fallback of the authenticated route
 * (`app/builder/[memorialId]/loading.tsx`) and, L7-B, the guest Builder
 * while its local draft is read (it used to show an empty page, black on a
 * device in dark mode).
 *
 * At this point the memorial has not been read yet, so its chosen
 * language is not available. The short status is deliberately shown in
 * the three Builder languages, following T01's existing pre-language
 * convention, rather than guessing from the browser or duplicating a
 * memorial read inside the fallback.
 *
 * UX-D2 — around it, the silhouette of a screen: a title, three choices.
 */
export function BuilderOpening() {
  return (
    <main className={`${screenStyles.page} ${playfairDisplay.variable} ${inter.variable}`}>
      <BuilderChrome nav={false} waiting />
      <div className={screenStyles.frame}>
        <Skeleton className={styles.title} />
        <div className={styles.status} aria-busy="true">
          <PendingActionLabel
            pending
            pendingLabel={
              <span className={styles.copy}>
                <span lang="fr">Ouverture de votre hommage…</span>
                <span lang="en">Opening your tribute…</span>
                <span lang="es">Abriendo su homenaje…</span>
              </span>
            }
          >
            {null}
          </PendingActionLabel>
        </div>
        <div className={styles.choices}>
          <Skeleton className={styles.choice} />
          <Skeleton className={styles.choice} />
          <Skeleton className={styles.choice} />
        </div>
      </div>
    </main>
  );
}
