import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/supabase/session";
import { sanitizeReturnPath } from "@/lib/auth/return-path";
import { isLanguage } from "@/config/languages";
import { translate } from "@/lib/i18n/translate";
import { LoginForm } from "@/components/auth/LoginForm";
import { BuilderBrand } from "@/components/builder/BuilderChrome";
import { inter } from "@/components/builder/fonts";
import styles from "./page.module.css";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string; langue?: string }>;
}) {
  const { error, next: rawNext, langue } = await searchParams;
  const language = typeof langue === "string" && isLanguage(langue) ? langue : "fr";
  // Mission 019C: a caller (e.g. /activate) may ask to be returned here
  // after signing in. Sanitized before it drives anything — see
  // lib/auth/return-path.ts.
  const next = sanitizeReturnPath(rawNext);

  // Already authenticated — no point showing the form again.
  const user = await getAuthenticatedUser();
  if (user) {
    redirect(next);
  }

  return (
    <main data-heritage-builder="" className={`${styles.main} ${inter.variable}`} lang={language}>
      <BuilderBrand />
      <h1 className={styles.title}>{translate(language, "account.loginTitle")}</h1>
      <p className={styles.subtitle}>
        {translate(language, "account.loginLede")}
      </p>

      {error === "auth" && (
        <p className={styles.callbackError} role="alert">
          {translate(language, "account.loginCallbackError")}
        </p>
      )}

      <LoginForm next={next} language={language} />
    </main>
  );
}
