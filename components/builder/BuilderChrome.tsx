import type { ReactNode } from "react";
import { WaitingLine } from "@/components/feedback/WaitingLine";
import { ProgressBar } from "./ProgressBar";
import { SpaceEntry } from "./SpaceEntry";
import { BuilderScreenNav } from "./journey/BuilderScreenNav";
import { inter, playfairDisplay } from "./fonts";
import styles from "./BuilderScreen.module.css";

/** The HERITAGE Hommage logo, in its own editorial lettering. */
export function BuilderBrand() {
  return (
    <div className={`${styles.brand} ${playfairDisplay.variable}`}>
      <p className={styles.wordmark}>HERITAGE</p>
      <p className={styles.wordmarkSub}>Hommage</p>
    </div>
  );
}

/**
 * UX-D1 — the head of every Builder screen, tribute screens included: the
 * logo, the progress bar, then the navigation row, on one common margin.
 */
export function BuilderChrome({ progress, waiting = false, status, nav = true }: {
  /** Absent: a screen outside the path (opening, welcome, error). */
  progress?: number;
  /** The screen itself is on its way: a light where the progress will be. */
  waiting?: boolean;
  /** The screen's save status (`AutosaveIndicator`), beside the logo. */
  status?: ReactNode;
  nav?: boolean;
}) {
  return (
    <header className={`${styles.chrome} ${inter.variable}`}>
      <div className={styles.head}>
        <BuilderBrand />
        {status}
      </div>
      {progress !== undefined && <ProgressBar value={progress} />}
      {waiting && <WaitingLine className={styles.waitingLine} />}
      {/* B03 — « Sommaire » and Étape 3's "Voir l'aperçu": render nothing
          unless this screen sits in a host that provides them. */}
      {nav && <BuilderScreenNav />}
      {/* UX-G — « Mon espace », on every screen of a signed-in family. */}
      <SpaceEntry />
    </header>
  );
}
