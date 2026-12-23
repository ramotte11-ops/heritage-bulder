"use client";

import { useActionState, useEffect, useState } from "react";
import { accountAction } from "@/app/auth/actions";
import type { Language } from "@/config/languages";
import { ACCOUNT_RESEND_SECONDS, type AccountFailure, type AccountFormState } from "@/lib/auth/account-state";
import type { TranslationKey } from "@/lib/i18n/keys";
import { translate, translateWith } from "@/lib/i18n/translate";
import { MailGlyph, StageIntro } from "@/components/builder/preview/publication/publication-parts";
import { WaitingDots } from "@/components/feedback/WaitingDots";
import styles from "@/components/builder/preview/publication/publication.module.css";

const FAILURE_KEY: Partial<Record<AccountFailure, TranslationKey>> = {
  invalid_email: "account.errorInvalidEmail",
  missing_password: "account.errorMissingPassword",
  invalid_credentials: "account.errorCredentials",
  invalid_code_format: "account.errorCodeFormat",
  invalid_or_expired_code: "account.errorCode",
  rate_limited: "account.errorRateLimited",
  signed_out: "verify.errorSignedOut",
  session_expired: "verify.errorSignedOut",
  email_taken: "verify.errorEmailTaken",
  email_locked: "verify.errorEmailLocked",
  same_email: "verify.errorSameEmail",
};

/**
 * QG 004-B — « Confirmez votre adresse e-mail », shown once, before the
 * first publication. A 6-digit code is sent to the address of the signed-in
 * account (read on the server, never typed here) and typed back in this tab.
 * « Ce n'est pas la bonne adresse ? » lets the family correct it (current
 * password, then a code sent to the NEW address), when the address is not
 * locked by a free-offer history. `onVerified` is called once the proof is
 * recorded; publishing stays the family's own next click.
 *
 * 05-R2-B — presented as interface B of « La dernière page », inside the
 * publication stage. The mechanism is unchanged: same server action and
 * intents, same steps, the same single 6-digit `one-time-code` field (read
 * through six engraved cells), the same resend delay. `accountEmail` is the
 * address the Preview described, for display only — the server reads the
 * account's address itself when it sends a code.
 */
export function EmailVerificationStep({
  language,
  onVerified,
  accountEmail = null,
  titleId = "publication-verify-title",
}: {
  language: Language;
  onVerified: () => void;
  accountEmail?: string | null;
  titleId?: string;
}) {
  const t = (key: TranslationKey) => translate(language, key);
  const [state, formAction, pending] = useActionState(accountAction, { step: "verify_email" } as AccountFormState);
  const [changing, setChanging] = useState<AccountFormState | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (state.step === "verified") onVerified();
  }, [onVerified, state]);
  const sentAt = state.sentAt ?? 0;
  useEffect(() => {
    if (sentAt === 0) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [sentAt]);
  const remaining = sentAt === 0 ? 0 : Math.max(0, Math.ceil((sentAt + ACCOUNT_RESEND_SECONDS * 1000 - now) / 1000));
  // « Ce n'est pas la bonne adresse ? » until the server answers again.
  const showChange = changing === state && state.step !== "change_email_code";
  const step = showChange ? "change_email" : state.step;
  const errorKey = state.error ? FAILURE_KEY[state.error] ?? "account.errorFailed" : null;
  const alert = errorKey && !showChange ? (
    <p role="alert" className={styles.alert} data-verify-error={state.error}>{t(errorKey)}</p>
  ) : null;
  const address = state.email ?? accountEmail;

  if (step === "verified") {
    return (
      <div className={styles.verifyMain} data-email-verification="verified">
        <p role="status" className={styles.status}>{t("verify.done")}</p>
      </div>
    );
  }

  const intro = (
    <StageIntro
      titleId={titleId}
      eyebrow={t("verify.eyebrow")}
      title={t(step === "change_email" ? "verify.changeHeading" : "verify.heading")}
      lede={t(step === "change_email" ? "verify.changeIntro" : "verify.intro")}
    />
  );

  if (step === "change_email") {
    return (
      <div className={styles.verifyMain} data-email-verification="change_email">
        {intro}
        <form action={formAction} className={styles.form} noValidate>
          <input type="hidden" name="intent" value="change_email_send" />
          <label className={styles.field}>
            <span>{t("verify.newEmail")}</span>
            <input type="email" name="newEmail" required autoComplete="email" inputMode="email" disabled={pending} />
          </label>
          <label className={styles.field}>
            <span>{t("verify.currentPassword")}</span>
            <input type="password" name="password" required autoComplete="current-password" disabled={pending} />
          </label>
          {state.step === "change_email" && errorKey ? (
            <p role="alert" className={styles.alert} data-verify-error={state.error}>{t(errorKey)}</p>
          ) : null}
          <div className={styles.formActions}>
            <button type="submit" className={styles.primary} disabled={pending} aria-busy={pending || undefined}>
              {pending ? <Pending label={t("account.pending")} /> : t("verify.changeSubmit")}
            </button>
            <button type="button" className={styles.link} onClick={() => setChanging(null)}>
              {t("account.back")}
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (step === "change_email_code") {
    return (
      <div className={styles.verifyMain} data-email-verification="change_email_code">
        {intro}
        <form action={formAction} className={styles.form} noValidate>
          <input type="hidden" name="intent" value="change_email_check" />
          <input type="hidden" name="newEmail" value={state.email ?? ""} />
          <p role="status" className={styles.status}>
            <CodeSentTo language={language} email={state.email ?? ""} />
          </p>
          <CodeField label={t("account.code")} disabled={pending} error={Boolean(errorKey)} />
          {alert}
          <div className={styles.formActions}>
            <button type="submit" className={styles.primary} disabled={pending} aria-busy={pending || undefined}>
              {pending ? <Pending label={t("account.pending")} /> : t("account.codeSubmit")}
            </button>
          </div>
        </form>
      </div>
    );
  }

  const sent = state.notice === "code_sent" || state.notice === "code_resent" || state.error === "invalid_or_expired_code" || state.error === "invalid_code_format";
  return (
    <div className={styles.verifyMain} data-email-verification={sent ? "code" : "start"}>
      {intro}
      <div className={styles.address}>
        <MailGlyph />
        <div>
          <p className={styles.addressLabel}>{t("verify.accountAddress")}</p>
          {address ? <p className={styles.addressValue}>{address}</p> : <p className={styles.addressHint}>{t("verify.codeToAccount")}</p>}
        </div>
        <button type="button" className={styles.link} onClick={() => setChanging(state)}>
          {t("verify.notMyAddress")}
        </button>
      </div>
      {sent ? (
        <form action={formAction} className={styles.form} noValidate>
          <input type="hidden" name="intent" value="verify_email_check" />
          <p role="status" className={styles.status}>
            <CodeSentTo language={language} email={state.email ?? ""} />
          </p>
          <CodeField label={t("account.code")} disabled={pending} error={Boolean(errorKey)} />
          {alert}
          <div className={styles.formActions}>
            <button type="submit" className={styles.primary} disabled={pending} aria-busy={pending || undefined}>
              {pending ? <Pending label={t("account.pending")} /> : t("account.codeSubmit")}
            </button>
          </div>
        </form>
      ) : null}
      <form action={formAction} className={sent ? styles.resend : styles.formActions} noValidate>
        <input type="hidden" name="intent" value="verify_email_send" />
        <button
          type="submit"
          className={sent ? styles.link : styles.primary}
          disabled={pending || remaining > 0}
          aria-busy={(!sent && pending) || undefined}
          data-verify-send
        >
          {remaining > 0
            ? translateWith(language, "account.resendWait", { seconds: remaining })
            : !sent && pending
              ? <Pending label={t("account.pending")} />
              : t(sent ? "account.resend" : "verify.send")}
        </button>
        {!sent ? alert : null}
      </form>
    </div>
  );
}

function Pending({ label }: { label: string }) {
  return (
    <>
      <span className={styles.spinner} aria-hidden="true" /> <WaitingDots /> {label}
    </>
  );
}

/** « Un code à 6 chiffres a été envoyé à {email}. » — l'adresse soulignée. */
function CodeSentTo({ language, email }: { language: Language; email: string }) {
  const text = translateWith(language, "verify.codeSentTo", { email: "\u0000" });
  const [before, after = ""] = text.split("\u0000");
  return (
    <>
      {before}
      <strong>{email}</strong>
      {after}
    </>
  );
}

/**
 * Le champ reste UNIQUE (`code`, 6 chiffres, `one-time-code`, comme avant) ;
 * six cases gravées en donnent la lecture. Le champ couvre les cases.
 */
function CodeField({ label, disabled, error }: { label: string; disabled: boolean; error: boolean }) {
  const [value, setValue] = useState("");
  const [focused, setFocused] = useState(false);
  return (
    <label className={styles.codeField} data-error={error || undefined} data-focused={focused || undefined}>
      <span>{label}</span>
      <span className={styles.codeBox}>
        <input
          type="text"
          name="code"
          required
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          minLength={6}
          maxLength={6}
          disabled={disabled}
          value={value}
          onChange={(event) => setValue(event.target.value.replace(/\D/g, "").slice(0, 6))}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          aria-invalid={error || undefined}
        />
        <span className={styles.codeCells} aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => (
            <span key={index} className={styles.codeCell} data-active={index === Math.min(value.length, 5) || undefined}>
              {value[index] ?? ""}
            </span>
          ))}
        </span>
      </span>
    </label>
  );
}
