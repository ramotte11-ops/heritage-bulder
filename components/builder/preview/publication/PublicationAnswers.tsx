"use client";

import Link from "@/components/navigation/IntentLink";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { PendingActionLabel } from "@/components/builder/PendingActionLabel";
import { ShareIcon } from "@/components/owner/FamilyIcons";
import type { Language } from "@/config/languages";
import { FAMILY_SPACE_PATH } from "@/lib/builder/family-space";
import { translate } from "@/lib/i18n/translate";
import { sharePath } from "@/lib/owner/sharing-paths";
import styles from "./publication.module.css";

/** 09-Q — to the confirmation page, once. Back from it returns to the creation. */
export function OpenConfirmation({ href }: { href: string }) {
  const router = useRouter();
  useEffect(() => router.push(href), [router, href]);
  return null;
}

function SpaceLink({ language }: { language: Language }) {
  return (
    <Link href={FAMILY_SPACE_PATH} className={styles.link} data-publication-space="">
      {translate(language, "owner.backToSpace")}
    </Link>
  );
}

export function PublicationUnsure({ language, checking, onCheck }: { language: Language; checking: boolean; onCheck: () => void }) {
  return (
    <div className={styles.answers}>
      <button type="button" className={styles.primary} disabled={checking} aria-busy={checking || undefined} onClick={onCheck} data-publication-check="">
        <PendingActionLabel pending={checking} pendingLabel={translate(language, "common.pleaseWait")}>
          {translate(language, "publish.unsureCta")}
        </PendingActionLabel>
      </button>
      <SpaceLink language={language} />
    </div>
  );
}

export function PublicationFailed({ language, onRetry }: { language: Language; onRetry: () => void }) {
  return (
    <div className={styles.answers}>
      <button type="button" className={styles.primary} onClick={onRetry} data-publication-retry="">
        {translate(language, "publish.failCta")}
      </button>
      <SpaceLink language={language} />
    </div>
  );
}

/** « Votre hommage a été actualisé »: the family will read this often, so it stays light. */
export function RepublishedActions({ language, publicSlug, memorialId }: { language: Language; publicSlug: string | null; memorialId: string | null }) {
  return (
    <div className={styles.answers} data-republished-actions="">
      {publicSlug !== null && (
        <a href={`/hommage/${encodeURIComponent(publicSlug)}`} target="_blank" rel="noopener noreferrer" className={styles.primary}>
          {translate(language, "published.view")}
          <span className={styles.srOnly}> {translate(language, "publish.newTab")}</span>
        </a>
      )}
      {memorialId !== null && (
        <Link href={sharePath(memorialId)} className={`${styles.ghost} ${styles.ghostLink}`}>
          <ShareIcon className={styles.ghostIcon} />
          {translate(language, "sharePage.link")}
        </Link>
      )}
      <SpaceLink language={language} />
      <p className={styles.sameAddress}>{translate(language, "republish.sameAddress")}</p>
    </div>
  );
}
