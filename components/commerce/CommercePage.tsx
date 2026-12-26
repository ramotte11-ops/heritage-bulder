import type { ReactNode } from "react";
import type { Language } from "@/config/languages";
import { BuilderBrand } from "@/components/builder/BuilderChrome";
import { SpaceLink } from "@/components/builder/SpaceEntry";
import { inter } from "@/components/builder/fonts";
import styles from "./commerce-page.module.css";

/**
 * Le cadre des écrans commerciaux (offre, paiement, clé, activation).
 *
 * UX-G — l'identité de l'atelier : même portée de jetons
 * (`styles/tokens/builder.css`), même logo, « Mon espace » en haut à droite
 * dès que la famille est connectée (`spaceHref`). L'ambiance de l'hommage
 * reste transmise aux surfaces ; l'atelier n'en change pas de couleurs.
 */
export function CommercePage({ language, ambiance, spaceHref, children }: {
  language: Language;
  ambiance: "light" | "dark";
  /** Absent : aucune session, donc aucun espace où revenir. */
  spaceHref?: string;
  children: ReactNode;
}) {
  return (
    <main data-heritage-builder="" className={`${styles.page} ${inter.variable}`} data-ambiance={ambiance} lang={language}>
      <header className={styles.header}>
        <BuilderBrand />
        {spaceHref !== undefined && <SpaceLink language={language} href={spaceHref} />}
      </header>
      <div className={styles.column}>{children}</div>
    </main>
  );
}
