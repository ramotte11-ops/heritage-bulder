import Link from "@/components/navigation/IntentLink";
import type { ReactNode } from "react";
import { signOut } from "@/app/auth/actions";
import { inter, playfairDisplay } from "@/components/builder/fonts";
import type { Language } from "@/config/languages";
import { translate } from "@/lib/i18n/translate";
import { NOTIFICATIONS_PATH } from "@/lib/owner/sharing-paths";
import { ChevronIcon, UserIcon } from "./FamilyIcons";
import { SignOutSubmit } from "./SignOutSubmit";
import styles from "./FamilySpace.module.css";

/**
 * Espace famille — le cadre commun des pages de l'espace, dans
 * l'identité de l'atelier de création (UX-F : même portée de jetons,
 * `styles/tokens/builder.css`) : logo, « Mon compte », titre. Aucune donnée, aucune décision :
 * la page qui l'utilise a déjà résolu la session.
 *
 * « Mon compte » est un `<details>` natif : il s'ouvre sans JavaScript et
 * ne contient que l'adresse du compte, « Mes notifications » et la
 * déconnexion existante (`signOut`, inchangée).
 */
export function FamilyShell({
  language,
  email,
  title,
  subtitle,
  homeHref,
  children,
}: {
  language: Language;
  email: string | null;
  /** Absent when the page draws its own (la page de confirmation, 09-Q). */
  title?: string;
  subtitle?: string | null;
  /** Where the logo leads: the dashboard itself. */
  homeHref: string;
  children: ReactNode;
}) {
  return (
    <main data-heritage-builder="" className={`${styles.space} ${playfairDisplay.variable} ${inter.variable}`} lang={language}>
      <div className={styles.frame}>
        <header className={styles.header}>
          <Link href={homeHref} className={styles.brand}>
            <p className={styles.wordmark}>HERITAGE</p>
            <p className={styles.wordmarkSub}>Hommage</p>
          </Link>

          {email ? (
            <details className={styles.account} data-family-account="">
              <summary className={styles.accountSummary} aria-label={translate(language, "owner.account")}>
                <UserIcon className={styles.accountIcon} />
                <span className={styles.accountLabel}>{translate(language, "owner.account")}</span>
                <ChevronIcon className={styles.accountChevron} />
              </summary>
              <div className={styles.accountPanel}>
                <p className={styles.accountEmail}>{email}</p>
                <Link href={NOTIFICATIONS_PATH} className={styles.signOut} data-family-notifications="">
                  {translate(language, "notifications.title")}
                </Link>
                <form action={signOut}>
                  <SignOutSubmit
                    className={styles.signOut}
                    label={translate(language, "owner.signOut")}
                    pendingLabel={translate(language, "owner.signingOut")}
                  />
                </form>
              </div>
            </details>
          ) : null}
        </header>

        {title ? <h1 className={styles.title}>{title}</h1> : null}
        {subtitle ? <p className={styles.subtitle}>{subtitle}</p> : null}

        {children}
      </div>
    </main>
  );
}
