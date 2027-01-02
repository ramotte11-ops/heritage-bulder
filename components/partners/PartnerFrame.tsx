import type { ReactNode } from "react";
import { BuilderBrand } from "@/components/builder/BuilderChrome";
import { inter, playfairDisplay } from "@/components/builder/fonts";
import styles from "./partner-space.module.css";

/** INFLUENCE-01 — le cadre de l'espace partenaire : anthracite et champagne, jetons de l'atelier. */
export function PartnerFrame({ action, demo = false, children }: { action?: ReactNode; demo?: boolean; children: ReactNode }) {
  return (
    <div data-heritage-builder="" className={`${styles.page} ${inter.variable} ${playfairDisplay.variable}`} lang="fr">
      <a className={styles.skip} href="#contenu">Aller au contenu</a>
      {demo ? <p className={styles.demo} role="note">Démonstration : partenaire, ventes et montants fictifs.</p> : null}
      <header className={styles.header}>
        <BuilderBrand />
        <div className={styles.headerSide}><span>Espace partenaire</span>{action}</div>
      </header>
      <main id="contenu" tabIndex={-1} className={styles.main}>{children}</main>
    </div>
  );
}
