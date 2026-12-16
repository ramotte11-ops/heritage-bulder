import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CommercePage } from "@/components/commerce/CommercePage";
import { StageIntro, surfaceClass } from "@/components/builder/preview/publication/publication-parts";
import styles from "@/components/builder/preview/publication/publication.module.css";
import pageStyles from "@/components/commerce/commerce-page.module.css";
import { loadFamilySpace } from "@/lib/owner/load-family-space";

/**
 * Chef 14, 14-T2 — entrée par clé ou carte cadeau : la famille identifiée
 * choisit l'hommage qu'elle souhaite passer en Premium. Seuls ses propres
 * hommages sont listés (propriétaire résolu côté serveur). La clé n'est
 * saisie qu'à l'étape suivante, pour l'hommage choisi.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Choisir l’hommage à passer en Premium",
  robots: { index: false, follow: false },
};

const STATE_LABELS: Record<string, string> = {
  in_preparation: "En préparation",
  published: "En ligne",
  editing: "En cours de modification",
  no_longer_visible: "Plus visible publiquement",
  voluntarily_withdrawn: "Retiré de la consultation",
};

export default async function KeyTargetSelectionPage() {
  const space = await loadFamilySpace();
  if (space.status === "visitor") redirect("/login?next=/owner/cle");
  const tributes = space.status === "ready" ? space.tributes.filter((tribute) => tribute.state !== "archived") : [];

  return (
    <CommercePage language="fr" ambiance="light">
      <section className={surfaceClass(styles.invite)} aria-labelledby="key-target-title" data-key-target-selection="">
        <div className={styles.inviteInner}>
          <StageIntro
            eyebrow="Hommage Premium"
            title="Quel hommage souhaitez-vous passer en Premium ?"
            lede="Choisissez l’hommage auquel vous destinez votre clé ou votre carte cadeau. Vous la saisirez à l’étape suivante ; rien n’est utilisé avant votre confirmation."
            titleId="key-target-title"
          />
          {tributes.length === 0 ? (
            <p className={styles.actionNote}>
              Aucun hommage n’est encore associé à votre compte. Pour créer un nouvel hommage avec votre clé, utilisez la page
              d’activation.
            </p>
          ) : (
            <ul className={pageStyles.actions} data-key-target-list="">
              {tributes.map((tribute) => (
                <li key={tribute.id}>
                  <Link
                    href={`/owner/hommages/${encodeURIComponent(tribute.id)}/cle`}
                    className={`${styles.ghost} ${pageStyles.secondaryAction}`}
                  >
                    {tribute.displayName ?? "Hommage sans nom"}
                    {tribute.years ? ` · ${tribute.years}` : ""}
                    {STATE_LABELS[tribute.state] ? ` — ${STATE_LABELS[tribute.state]}` : ""}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <div className={`${styles.inviteActions} ${pageStyles.actions}`}>
            <Link href="/owner" className={`${styles.ghost} ${pageStyles.secondaryAction}`}>
              Retour à mon espace familial
            </Link>
            <Link href="/activate" className={`${styles.ghost} ${pageStyles.secondaryAction}`}>
              Créer un nouvel hommage avec ma clé
            </Link>
          </div>
        </div>
      </section>
    </CommercePage>
  );
}
