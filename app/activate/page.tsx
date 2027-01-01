import { getAuthenticatedUser } from "@/lib/supabase/session";
import { LoginForm } from "@/components/auth/LoginForm";
import { ActivateForm } from "@/components/activate/ActivateForm";
import { EtsyClaimButton } from "@/components/activate/EtsyClaimButton";
import { isEtsyChannelConfigured } from "@/lib/integration/etsy/config";
import Link from "@/components/navigation/IntentLink";
import type { ReactNode } from "react";
import { LANGUAGES, isLanguage, type Language } from "@/config/languages";
import { CommercePage } from "@/components/commerce/CommercePage";
import { StageIntro } from "@/components/builder/preview/publication/publication-parts";
import { surfaceClass } from "@/components/builder/preview/publication/publication-surface";
import surface from "@/components/builder/preview/publication/publication.module.css";
import commerce from "@/components/commerce/commerce-page.module.css";
import keyStyles from "@/components/commerce/key-conversion.module.css";
import { activateText, type ActivateTextKey } from "@/lib/entitlement/activate-texts";
import styles from "./page.module.css";

/**
 * Mission 019C — the generic HERITAGE activation surface.
 * Mission 019B — plus the nominal purchase confirmation.
 *
 * Architecture this page sits in the middle of:
 *
 *   commercial channel -> Entitlement -> /activate -> HERITAGE Auth
 *                       -> redemption -> Owner + Memorial -> Builder
 *
 * ## What Mission 019B changed, and what it deliberately did not
 *
 * The page keeps Mission 019C's structure, spacing and vocabulary. No
 * redesign: the same eyebrow, the same title, the same bordered notice,
 * the same button and input styling. What changed is the ORDER of the
 * two ways in.
 *
 * The nominal action is now confirming the purchase — one button, no
 * typing. The activation key has become what it was always meant to be:
 * a recovery path, folded into a `<details>` the family opens only if
 * they need it. It is never presented as an equal alternative, and it is
 * never first.
 *
 * A `<details>` element rather than a client-side toggle because it needs
 * no JavaScript at all to work, and because "discreet, still reachable"
 * is exactly what the element means. The server decides its initial
 * `open` state from `?claim=`, so a family sent back here after a
 * fruitless Etsy round-trip finds the key field already unfolded rather
 * than having to look for it.
 *
 * ## Etsy stops here
 *
 * This page is the last place in the entire client parcours where the
 * word Etsy appears. Past the redirect into `/builder/{memorialId}`
 * there is no Etsy button, logo, wording, state or logic anywhere — the
 * Builder is handed an authorised memorial and knows nothing about where
 * it came from.
 *
 * ## T2-UX (UX-04) — the commercial screens' frame, in three languages
 *
 * The page now sits in the light frame of the other commercial screens
 * (`CommercePage`, the key conversion's surface and controls) and speaks
 * FR, EN or ES (`?langue=`, French by default). Same branches, same forms,
 * same Server Actions, same redirects: only the words and the look changed.
 *
 * `dynamic = "force-dynamic"` because the answer depends on who is
 * asking — a cached render of this page would be a cached render of
 * somebody's session state.
 */
export const dynamic = "force-dynamic";

/**
 * The closed set of words `/api/etsy/callback` may send back. Nothing
 * here identifies an account, an order or a right — each one only picks
 * which sentence to show. An unrecognised value is ignored entirely.
 */
const CLAIM_NOTICES = {
  recovery: "activate.claim.recovery",
  support: "activate.claim.support",
  retry: "activate.claim.retry",
  failed: "activate.claim.failed",
} as const satisfies Record<string, ActivateTextKey>;

type ClaimNotice = keyof typeof CLAIM_NOTICES;

function parseClaimNotice(value: string | undefined): ClaimNotice | null {
  return value !== undefined && Object.hasOwn(CLAIM_NOTICES, value)
    ? (value as ClaimNotice)
    : null;
}

const LANGUAGE_LABELS: Readonly<Record<Language, string>> = { fr: "Français", en: "English", es: "Español" };
const LANGUAGE_ORDER: readonly Language[] = ["fr", "en", "es"];

function ActivateFrame({
  language,
  lede,
  claim,
  signedIn = false,
  children,
}: {
  language: Language;
  lede: string;
  claim: ClaimNotice | null;
  signedIn?: boolean;
  children: ReactNode;
}) {
  const t = (key: ActivateTextKey) => activateText(language, key);
  const hrefFor = (target: Language) => {
    const query = new URLSearchParams({ langue: target, ...(claim ? { claim } : {}) });
    return `/activate?${query.toString()}`;
  };
  return (
    <CommercePage language={language} ambiance="light" spaceHref={signedIn ? "/owner" : undefined}>
      <title>{t("activate.pageTitle")}</title>
      <section
        className={`${surfaceClass(surface.invite)} ${keyStyles.flow}`}
        data-ambiance="light"
        aria-labelledby="activate-title"
        data-activate=""
      >
        <div className={`${surface.inviteInner} ${keyStyles.inner}`}>
          <nav className={styles.languages} aria-label={t("activate.languages")}>
            {LANGUAGE_ORDER.filter((code) => (LANGUAGES as readonly string[]).includes(code)).map((code) => (
              <Link
                key={code}
                href={hrefFor(code)}
                lang={code}
                hrefLang={code}
                aria-current={code === language ? "true" : undefined}
                className={styles.language}
              >
                {LANGUAGE_LABELS[code]}
              </Link>
            ))}
          </nav>
          <StageIntro eyebrow={t("activate.eyebrow")} title={t("activate.title")} lede={lede} titleId="activate-title" />
          {children}
        </div>
      </section>
    </CommercePage>
  );
}

export default async function ActivatePage({
  searchParams,
}: {
  searchParams: Promise<{ claim?: string; langue?: string | string[] }>;
}) {
  const user = await getAuthenticatedUser();
  const { claim, langue } = await searchParams;
  const language: Language = typeof langue === "string" && isLanguage(langue) ? langue : "fr";
  const t = (key: ActivateTextKey) => activateText(language, key);
  const notice = parseClaimNotice(claim);

  if (!user) {
    // Unchanged from Mission 019C. The session has to exist before a
    // claim, whichever way the family proves their purchase, because it
    // is the identity the right will be attributed to.
    return (
      <ActivateFrame language={language} lede={t("activate.signInLede")} claim={notice}>
        <div className={styles.access}>
          <LoginForm next="/activate" language={language} />
        </div>
      </ActivateFrame>
    );
  }

  const etsyAvailable = isEtsyChannelConfigured();

  // The key path opens by itself when the Etsy round-trip found nothing,
  // and whenever Etsy is not an option on this deployment at all.
  const recoveryOpen = notice === "recovery" || !etsyAvailable;
  const formAppearance = {
    form: keyStyles.form,
    field: keyStyles.field,
    submit: `${surface.primary} ${commerce.primaryAction} ${styles.submit}`,
    error: keyStyles.error,
    success: styles.status,
  };
  const carry = language === "fr" ? "" : `?langue=${language}`;

  return (
    <ActivateFrame language={language} lede={t(etsyAvailable ? "activate.etsyLede" : "activate.keyLede")} claim={notice} signedIn>
      {notice && (
        <p role="status" className={styles.claimNotice}>
          {t(CLAIM_NOTICES[notice])}
        </p>
      )}

      {etsyAvailable ? (
        <>
          <EtsyClaimButton
            language={language}
            appearance={{ form: keyStyles.form, submit: formAppearance.submit, error: keyStyles.error }}
          />

          <details className={styles.recovery} open={recoveryOpen}>
            <summary className={styles.recoverySummary}>{t("activate.recoverySummary")}</summary>
            <ActivateForm language={language} appearance={formAppearance} />
          </details>
        </>
      ) : (
        <ActivateForm language={language} appearance={formAppearance} />
      )}

      {/* Chef 14, 14-T2 — une clé peut aussi passer en Premium un hommage déjà commencé. */}
      <p className={styles.convert} data-activate-convert="">
        {t("activate.convertLead")}{" "}
        <Link href={`/owner/cle${carry}`}>{t("activate.convertLink")}</Link>.
      </p>
    </ActivateFrame>
  );
}
