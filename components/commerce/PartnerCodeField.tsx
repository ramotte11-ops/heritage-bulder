"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import type { Language } from "@/config/languages";
import type { PartnerCodeActions } from "@/lib/commerce/family/family-commerce-types";
import type { TranslationKey } from "@/lib/i18n/keys";
import { translate, translateWith } from "@/lib/i18n/translate";
import type { CompleteOfferPrice } from "@/lib/memorial/publication-preview-types";
import { discountedTotal, percentText } from "@/lib/partners/offer";
import { PendingActionLabel } from "@/components/builder/PendingActionLabel";
import styles from "./partner-code.module.css";

/**
 * INFLUENCE-01 — le code d'un partenaire, sur l'offre complète. Discret : une
 * famille sans code n'a rien à faire. Un code confirmé ici l'emporte sur un
 * lien suivi. Le serveur valide le code ; le total montré est celui que le
 * départ vers le paiement présentera, puis que la base recalculera.
 */
export function PartnerCodeField({ language, price, actions, disabled = false, onChange }: {
  language: Language;
  price: CompleteOfferPrice | null;
  actions?: PartnerCodeActions;
  disabled?: boolean;
  onChange: (price: CompleteOfferPrice) => void;
}) {
  const t = (key: TranslationKey) => translate(language, key);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<"offer.codeInvalid" | "offer.codeFailed" | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const id = useId();
  if (price === null || price.partner === undefined || actions === undefined) return null;
  const current = price;

  async function run(action: () => ReturnType<PartnerCodeActions["remove"]>) {
    if (pending || disabled) return;
    setPending(true);
    setProblem(null);
    const result = await action().catch(() => ({ kind: "failed" as const }));
    setPending(false);
    if (result.kind === "applied") {
      onChange({ ...current, partner: { ...result.partner, totalMinor: discountedTotal(current.amountMinor, result.partner.discountBasisPoints) } });
      setOpen(false);
      requestAnimationFrame(() => status.current?.focus());
    } else if (result.kind === "removed") {
      onChange({ ...current, partner: null });
      setOpen(true);
      requestAnimationFrame(() => input.current?.focus());
    } else {
      setProblem(result.kind === "unavailable" ? "offer.codeInvalid" : "offer.codeFailed");
      input.current?.focus();
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const code = input.current?.value ?? "";
    if (code.trim() !== "") void run(() => actions!.apply(code));
  }

  const alert = problem ? <p id={`${id}-problem`} className={styles.problem} role="alert">{t(problem)}</p> : null;

  if (price.partner) {
    const { code, displayName, discountBasisPoints } = price.partner;
    return (
      <div className={styles.applied} data-partner-code={code}>
        <p ref={status} tabIndex={-1} role="status">
          {translateWith(language, "offer.codeApplied", { code, name: displayName, percent: percentText(discountBasisPoints, language) })}
        </p>
        <button type="button" className={styles.link} disabled={disabled || pending} onClick={() => void run(actions.remove)}>{t("offer.codeRemove")}</button>
        {alert}
      </div>
    );
  }
  if (!open) {
    return (
      <button type="button" className={styles.ask} disabled={disabled} aria-expanded={false} onClick={() => { setOpen(true); requestAnimationFrame(() => input.current?.focus()); }}>
        {t("offer.codeAsk")}
      </button>
    );
  }
  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <label htmlFor={`${id}-code`}>{t("offer.codeLabel")}</label>
      <div className={styles.row}>
        <input ref={input} id={`${id}-code`} name="code" type="text" maxLength={40} autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
          disabled={disabled || pending} aria-invalid={problem === "offer.codeInvalid" || undefined} aria-describedby={problem ? `${id}-problem` : undefined} />
        <button type="submit" disabled={disabled || pending} aria-busy={pending || undefined}>
          <PendingActionLabel pending={pending} pendingLabel={t("offer.codeApplying")}>{t("offer.codeApply")}</PendingActionLabel>
        </button>
      </div>
      {alert}
    </form>
  );
}
