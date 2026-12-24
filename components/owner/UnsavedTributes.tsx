"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Language } from "@/config/languages";
import { SPACE_CREATION_HREF } from "@/lib/guest-draft/guest-entry";
import { createIndexedDbGuestDraftV3Store, type GuestDraftV3Store } from "@/lib/guest-draft/guest-draft-v3-store";
import { translate, translateWith } from "@/lib/i18n/translate";
import { readHero } from "@/lib/memorial/hero";
import styles from "./FamilySpace.module.css";

interface UnsavedTribute {
  id: string;
  name: string | null;
}

/**
 * UX-F (F09) — the tributes begun in THIS browser and saved in no account.
 * « Créer un nouvel hommage » sets them aside: this is where they are found
 * again. Read locally only; nothing is sent, and nothing is shown without one.
 */
export function UnsavedTributes({
  language,
  createStore = createIndexedDbGuestDraftV3Store,
}: {
  language: Language;
  createStore?: () => Pick<GuestDraftV3Store, "listStarted" | "resume">;
}) {
  const router = useRouter();
  const [tributes, setTributes] = useState<readonly UnsavedTribute[]>([]);
  const [opening, setOpening] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void createStore().listStarted().then((drafts) => {
      if (active) setTributes(drafts.map((draft) => ({ id: draft.draftId, name: readHero(draft.content).displayName })));
    });
    return () => {
      active = false;
    };
  }, [createStore]);

  if (tributes.length === 0) return null;

  async function resume(id: string) {
    if (opening !== null) return;
    setOpening(id);
    setFailed(false);
    if ((await createStore().resume(id)).ok) {
      router.push(SPACE_CREATION_HREF);
      return;
    }
    setOpening(null);
    setFailed(true);
  }

  return (
    <section className={styles.unsaved} aria-labelledby="unsaved-tributes" data-unsaved-tributes="">
      <h3 id="unsaved-tributes" className={styles.unsavedTitle}>
        {translate(language, "owner.unsavedTitle")}
      </h3>
      <ul className={styles.unsavedList}>
        {tributes.map(({ id, name }) => (
          <li key={id} className={styles.unsavedItem}>
            <span>{name ?? translate(language, "owner.defaultName")}</span>
            <button
              type="button"
              className={styles.pill}
              disabled={opening !== null}
              aria-busy={opening === id || undefined}
              aria-label={name === null ? undefined : translateWith(language, "owner.unsavedResumeNamed", { name })}
              onClick={() => void resume(id)}
            >
              {translate(language, opening === id ? "common.pleaseWait" : "owner.unsavedResume")}
            </button>
          </li>
        ))}
      </ul>
      {failed ? (
        <p role="alert" className={styles.note}>
          {translate(language, "owner.unsavedFailed")}
        </p>
      ) : null}
    </section>
  );
}
