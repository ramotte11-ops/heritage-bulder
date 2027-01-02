import type { Metadata } from "next";
import { isLanguage, type Language } from "@/config/languages";
import Link from "@/components/navigation/IntentLink";
import { redirect } from "next/navigation";
import { CommercePage } from "@/components/commerce/CommercePage";
import { StageIntro } from "@/components/builder/preview/publication/publication-parts";
import { surfaceClass } from "@/components/builder/preview/publication/publication-surface";
import styles from "@/components/builder/preview/publication/publication.module.css";
import pageStyles from "@/components/commerce/commerce-page.module.css";
import { keyConversionTexts, type KeyConversionTexts } from "@/lib/entitlement/key-conversion-view";
import { loadFamilySpace } from "@/lib/owner/load-family-space";

/**
 * Chef 14, 14-T2 — entrée par clé ou carte cadeau : la famille identifiée
 * choisit l'hommage qu'elle souhaite passer en Premium. Seuls ses propres
 * hommages sont listés (propriétaire résolu côté serveur). La clé n'est
 * saisie qu'à l'étape suivante, pour l'hommage choisi.
 *
 * Langue : `?langue=` explicite, sinon celle du premier hommage qui en a une,
 * sinon le français (même règle que l'espace familial). Le choix est
 * transmis à l'étape suivante.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

function stateLabel(t: KeyConversionTexts, state: string): string | null {
  switch (state) {
    case "in_preparation":
    case "published":
    case "editing":
    case "no_longer_visible":
    case "voluntarily_withdrawn":
    case "kept_private_after_conversion":
      return t.text(`keyConversion.state.${state}`);
    default:
      return null;
  }
}

export default async function KeyTargetSelectionPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const space = await loadFamilySpace();
  if (space.status === "visitor") redirect("/login?next=/owner/cle");
  const living = space.status === "ready" ? space.tributes.filter((tribute) => tribute.state !== "archived") : [];
  // T2-UX (UX-06) — un hommage déjà Premium ne se propose plus à la conversion
  // (affichage seulement : le serveur refuse de toute façon une seconde clé).
  const tributes = living.filter((tribute) => !tribute.premium);
  const query = await searchParams;
  const languageParam = typeof query.langue === "string" && isLanguage(query.langue) ? query.langue : null;
  const language: Language =
    languageParam ?? living.find((tribute) => tribute.language !== null)?.language ?? "fr";
  const t = keyConversionTexts(language);
  const carry = languageParam ? `?langue=${languageParam}` : "";

  return (
    <CommercePage language={language} ambiance="light" spaceHref={`/owner${carry}`}>
      <title>{t.text("keyConversion.selectPageTitle")}</title>
      <section className={surfaceClass(styles.invite)} data-ambiance="light" aria-labelledby="key-target-title" data-key-target-selection="">
        <div className={styles.inviteInner}>
          <StageIntro
            eyebrow={t.text("keyConversion.eyebrow")}
            title={t.text("keyConversion.selectTitle")}
            lede={t.text("keyConversion.selectLede")}
            titleId="key-target-title"
          />
          {tributes.length === 0 ? (
            <p className={styles.actionNote}>
              {t.text(living.length > 0 ? "keyConversion.selectAllPremium" : "keyConversion.selectEmpty")}
            </p>
          ) : (
            <ul className={pageStyles.targets} data-key-target-list="">
              {tributes.map((tribute) => {
                const label = stateLabel(t, tribute.state);
                return (
                <li key={tribute.id}>
                  <Link
                    href={`/owner/hommages/${encodeURIComponent(tribute.id)}/cle${carry}`}
                    className={pageStyles.target}
                  >
                    {tribute.displayName ?? t.text("keyConversion.defaultName")}
                    {tribute.years || label ? (
                      <span className={pageStyles.targetDetail}>{[tribute.years, label].filter(Boolean).join(" · ")}</span>
                    ) : null}
                  </Link>
                </li>
                );
              })}
            </ul>
          )}
          <div className={`${styles.inviteActions} ${pageStyles.actions}`}>
            <Link href={`/owner${carry}`} className={`${styles.ghost} ${pageStyles.secondaryAction}`}>
              {t.text("keyConversion.backSpace")}
            </Link>
            <Link href="/activate" className={`${styles.ghost} ${pageStyles.secondaryAction}`}>
              {t.text("keyConversion.createWithKey")}
            </Link>
          </div>
        </div>
      </section>
    </CommercePage>
  );
}
