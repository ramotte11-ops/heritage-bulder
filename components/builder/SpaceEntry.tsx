"use client";

import { useLinkStatus } from "next/link";
import Link from "@/components/navigation/IntentLink";
import { useRouter } from "next/navigation";
import type { MouseEvent, ReactNode } from "react";
import type { Language } from "@/config/languages";
import { FAMILY_SPACE_PATH } from "@/lib/builder/family-space";
import { translate } from "@/lib/i18n/translate";
import { WaitingDots } from "@/components/feedback/WaitingDots";
import { PendingConfirm, useGuardedNavigation } from "./journey/JourneyEntry";
import { useJourney, type JourneyNavigation } from "./journey/journey-context";
import { useOwnerSpace } from "./owner-space";
import styles from "./SpaceEntry.module.css";

/**
 * UX-G — « Mon espace »: the one permanent way back to the family space, in
 * the top right corner of the workshop's header, of the Preview's bar and of
 * the commercial screens.
 *
 * In the workshop it saves first (the guard every move of the journey goes
 * through): the family space only opens once everything is saved. If it
 * could not be, the screen stays with what was typed, says so, and the same
 * gesture tries again. A question is asked only for an answer that cannot be
 * saved as it stands.
 */
export function SpaceEntry({ place = "header" }: { place?: Place }) {
  const language = useOwnerSpace();
  const journey = useJourney();
  if (language === null) return null;
  // Before the first question, nothing is typed: a plain link.
  if (journey === null) return <SpaceLink language={language} place={place} />;
  return <GuardedSpaceEntry journey={journey} place={place} />;
}

type Place = "header" | "bar" | "page";

function GuardedSpaceEntry({ journey, place }: { journey: JourneyNavigation; place: Place }) {
  const router = useRouter();
  const guard = useGuardedNavigation(journey);
  const { language, saveBeforeLeaving } = journey;
  const waiting = guard.activeKey !== null;

  function leave(event: MouseEvent<HTMLAnchorElement>) {
    // Another tab leaves this one as it is.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    guard.run("space", async (startTransition) => {
      if (saveBeforeLeaving !== undefined && !(await saveBeforeLeaving())) return false;
      startTransition(() => router.push(FAMILY_SPACE_PATH));
      return true;
    });
  }

  return (
    <>
      <Link href={FAMILY_SPACE_PATH} className={`${styles.entry} ${styles[place]}`} aria-busy={waiting || undefined} onClick={leave} data-space-entry="">
        <Face language={language} waiting={waiting} />
      </Link>
      {(guard.waiting || guard.failed) && (
        <div className={styles.messages}>
          {guard.waiting && <PendingConfirm journey={journey} onStay={guard.stay} onLeave={guard.leave} />}
          {guard.failed && (
            <p role="alert" className={styles.error} data-space-entry-failed="">
              {translate(language, "journey.saveFailed")}
            </p>
          )}
        </div>
      )}
    </>
  );
}

/** The same way back where nothing is being typed (commercial screens). */
export function SpaceLink({ language, href = FAMILY_SPACE_PATH, place = "page" }: { language: Language; href?: string; place?: Place }) {
  return (
    <Link href={href} className={`${styles.entry} ${styles[place]}`} data-space-entry="">
      <LinkFace language={language} />
    </Link>
  );
}

function LinkFace({ language }: { language: Language }) {
  const { pending } = useLinkStatus();
  return <Face language={language} waiting={pending} />;
}

function Face({ language, waiting }: { language: Language; waiting: boolean }): ReactNode {
  return (
    <>
      <span className={styles.sign}>
        {waiting ? (
          <WaitingDots />
        ) : (
          <svg className={styles.house} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M3.5 11.25 12 4l8.5 7.25M6 9.5V19.5h4.25V14.25h3.5V19.5H18V9.5" />
          </svg>
        )}
      </span>
      <span className={styles.label}>{translate(language, "space.entry")}</span>
      <span role="status" className={styles.srOnly}>
        {waiting ? translate(language, "common.pleaseWait") : null}
      </span>
    </>
  );
}
