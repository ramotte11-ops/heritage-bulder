"use client";

import { useState, type FormEvent } from "react";
import { ChoiceCard } from "@/components/builder/ChoiceCard";
import { PrimaryButton } from "@/components/builder/PrimaryButton";
import type { Language } from "@/config/languages";
import { translate } from "@/lib/i18n/translate";
import { NOTIFICATION_RHYTHMS, isNotificationRhythm, type NotificationRhythm } from "@/lib/owner/notification-rhythm";
import { CheckIcon } from "../FamilyIcons";
import styles from "./TributeSharing.module.css";

/** 09-Q — saved on the family's own click only; said once the server has confirmed. */
export function NotificationRhythmForm({ language, rhythm, save }: {
  language: Language;
  rhythm: NotificationRhythm;
  save: (rhythm: NotificationRhythm) => Promise<"saved" | "failed">;
}) {
  const [choice, setChoice] = useState(rhythm);
  const [state, setState] = useState<"idle" | "pending" | "saved" | "failed">("idle");
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (state === "pending") return;
    setState("pending");
    try {
      setState(await save(choice));
    } catch {
      setState("failed");
    }
  }

  return (
    <form className={styles.prefs} onSubmit={(event) => void submit(event)} data-notification-rhythm="">
      <fieldset className={styles.fieldset} disabled={state === "pending"}>
        <legend className={`${styles.text} ${styles.legend}`}>{t("notifications.lede")}</legend>
        <div className={styles.choices}>
          {NOTIFICATION_RHYTHMS.map((value) => (
            <ChoiceCard key={value} id={`rhythm-${value}`} name="rhythm" value={value} checked={choice === value}
              onChange={(next) => { if (isNotificationRhythm(next)) setChoice(next); setState("idle"); }}>
              {t(`notifications.${value}`)}
            </ChoiceCard>
          ))}
        </div>
      </fieldset>
      <p className={styles.hint}>{t("notifications.note")}</p>
      <PrimaryButton type="submit" pending={state === "pending"} pendingLabel={t("common.pleaseWait")}>{t("notifications.save")}</PrimaryButton>
      <p role="status" className={state === "failed" ? `${styles.failed} ${styles.outcome}` : `${styles.said} ${styles.outcome}`} data-notification-state={state}>
        {state === "saved" ? <><CheckIcon />{t("notifications.saved")}</> : state === "failed" ? t("notifications.failed") : null}
      </p>
    </form>
  );
}
