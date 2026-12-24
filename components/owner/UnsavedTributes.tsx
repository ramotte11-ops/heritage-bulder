"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Language } from "@/config/languages";
import { GUEST_CREATION_HREF, SPACE_CREATION_HREF } from "@/lib/guest-draft/guest-entry";
import { createIndexedDbGuestDraftV3Store, type GuestDraftV3Store } from "@/lib/guest-draft/guest-draft-v3-store";
import { translate, translateWith } from "@/lib/i18n/translate";
import { readHero } from "@/lib/memorial/hero";
import { useSameAccount } from "./use-same-account";
import { WaitingLink } from "../builder/WaitingLink";
import styles from "./FamilySpace.module.css";

interface UnsavedTribute {
  id: string;
  name: string | null;
}

/**
 * UX-F (F09) — the tributes THIS account began in this browser and has not
 * saved yet. « Créer un nouvel hommage » sets them aside: this is where they
 * are found again. Read locally only, and shown only while the account is the
 * one signed in.
 *
 * The browser's guest draft belongs to no account: its presence is said,
 * without its name, and it opens where it always did.
 */
export function UnsavedTributes({
  language,
  account,
  createStore = createIndexedDbGuestDraftV3Store,
}: {
  language: Language;
  account: string;
  createStore?: (account: string | null) => Pick<GuestDraftV3Store, "listStarted" | "resume">;
}) {
  const router = useRouter();
  const [tributes, setTributes] = useState<readonly UnsavedTribute[]>([]);
  const [guest, setGuest] = useState(false);
  const { state } = useSameAccount(account, tributes.length > 0);
  const [opening, setOpening] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void createStore(null).listStarted().then((drafts) => {
      if (active) setGuest(drafts.length > 0);
    });
    void createStore(account).listStarted().then((drafts) => {
      if (active) setTributes(drafts.map((draft) => ({ id: draft.draftId, name: readHero(draft.content).displayName })));
    });
    return () => {
      active = false;
    };
  }, [account, createStore]);

  const shown = tributes.length > 0 && state === "same";
  if (!shown && !guest) return null;

  async function resume(id: string) {
    if (opening !== null) return;
    setOpening(id);
    setFailed(false);
    if ((await createStore(account).resume(id)).ok) {
      router.push(SPACE_CREATION_HREF);
      return;
    }
    setOpening(null);
    setFailed(true);
  }

  return (
    <section className={styles.unsaved} aria-label={translate(language, "owner.unsavedTitle")} data-unsaved-tributes="">
      {shown ? (<>
      <h3 className={styles.unsavedTitle}>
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
      </>) : null}
      {guest ? (
        <div className={styles.unsavedItem} data-guest-draft="">
          <span>{translate(language, "owner.guestDraft")}</span>
          <WaitingLink className={styles.pill} href={GUEST_CREATION_HREF} pendingLabel={translate(language, "common.pleaseWait")}>
            {translate(language, "owner.guestDraftOpen")}
          </WaitingLink>
        </div>
      ) : null}
      {failed ? (
        <p role="alert" className={styles.note}>
          {translate(language, "owner.unsavedFailed")}
        </p>
      ) : null}
    </section>
  );
}
