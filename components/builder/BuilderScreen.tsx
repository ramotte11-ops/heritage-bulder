import type { ReactNode } from "react";
import { BuilderChrome } from "./BuilderChrome";
import { playfairDisplay, inter } from "./fonts";
import styles from "./BuilderScreen.module.css";

interface BuilderScreenProps {
  /** 0 to 1 — see ProgressBar's own docstring for why this is a
   * fraction, never a step count. Each screen decides its own value. */
  progress: number;
  /** Builder continuity mission — optional save-status line
   * (`AutosaveIndicator`), shown in the header beside the logo. Absent on
   * screens that do not autosave: nothing changes for them. */
  status?: ReactNode;
  /**
   * UX-A15 — permet à un écran d'avoir un élément collant (`position:
   * sticky`) : la page découpe son contenu avec `overflow: clip`, identique
   * visuellement à `hidden` mais sans créer de conteneur de défilement (qui
   * neutraliserait le collant). Absent : rien ne change pour l'écran.
   */
  allowSticky?: boolean;
  /** 13-L2 — a wider frame at the Desktop breakpoint, for screens that show
   * two tools side by side (T07's double crop). Absent: nothing changes. */
  wide?: boolean;
  /** UX-B — `false`: a screen that is itself the way in (the return
   * welcome) shows no navigation row. */
  nav?: boolean;
  children: ReactNode;
}

/**
 * Mission 024 — the chrome every Builder Guided Flow screen shares, so that
 * no step can drift from the others. UX-D1: the logo, the progress bar and
 * the compact navigation across the page (`BuilderChrome`), then the
 * screen's own content in one left-aligned reading column.
 *
 * Takes only `progress`, an optional `status` slot and `children` — nothing
 * about language, editorial context, or any other domain concept. A
 * screen's own body (title, copy, options, CTA, form) is entirely its own
 * concern, composed as `children`.
 */
export function BuilderScreen({ progress, status, allowSticky = false, wide = false, nav = true, children }: BuilderScreenProps) {
  return (
    <main className={`${styles.page} ${allowSticky ? styles.pageAllowsSticky : ""} ${playfairDisplay.variable} ${inter.variable}`}>
      <BuilderChrome progress={progress} status={status} nav={nav} />
      <div className={`${styles.frame} ${wide ? styles.frameWide : ""}`}>
        {children}
      </div>
    </main>
  );
}
