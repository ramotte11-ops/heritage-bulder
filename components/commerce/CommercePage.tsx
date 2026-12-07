import type { ReactNode } from "react";
import type { Language } from "@/config/languages";
import styles from "./commerce-page.module.css";

/** Chef 10, 10-C.1-C — le cadre d'un écran de paiement, dans l'ambiance de l'hommage. */
export function CommercePage({ language, ambiance, children }: { language: Language; ambiance: "light" | "dark"; children: ReactNode }) {
  return (
    <main className={styles.page} data-ambiance={ambiance} lang={language}>
      <div className={styles.column}>{children}</div>
    </main>
  );
}
