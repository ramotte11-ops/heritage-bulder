"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  beginGuestDraftTransferAction,
  commitGuestDraftTransferAction,
  previewGuestDraftSaveAction,
  recordGuestTransferPhotoAction,
} from "@/app/brouillon/reprise/actions";
import { signOutGuestDraftAccountAction } from "@/app/brouillon/reprise/change-account-action";
import {
  finalizeHeroPhotoUploadAction,
  reserveHeroPhotoUploadAction,
} from "@/app/builder/[memorialId]/media-actions";
import {
  finalizeGalleryPhotoUploadAction,
  reserveGalleryPhotoUploadAction,
} from "@/app/builder/[memorialId]/gallery-media-actions";
import type { Language } from "@/config/languages";
import { createIndexedDbGuestDraftV3Store } from "@/lib/guest-draft/guest-draft-v3-store";
import { GUEST_CREATION_HREF, SPACE_CREATION_HREF } from "@/lib/guest-draft/guest-entry";
import type { PreviewGuestSaveResult } from "@/lib/guest-draft/guest-draft-transfer";
import { serializableGuestDraft } from "@/lib/guest-draft/guest-transfer-plan";
import { formatCount, LIFE_STORY_CHAPTER_MAX } from "@/lib/memorial/life-story-limit";
import { translate, translateWith } from "@/lib/i18n/translate";
import { uploadAuthenticatedGalleryPhoto } from "@/lib/media/authenticated-gallery-upload";
import { Skeleton } from "@/components/feedback/Skeleton";
import { PendingActionLabel } from "../PendingActionLabel";
import { WaitingLink } from "../WaitingLink";
import { durableSaveHref } from "../guest/GuestDurableSaveEntry";
import { DURABLE_SAVE_FALLBACK_LANGUAGE } from "./durable-save-language";
import {
  runGuestDraftTransfer,
  type GuestTransferProgress,
  type GuestTransferRunResult,
} from "./run-guest-draft-transfer";
import styles from "./DurableSave.module.css";

type SavePreview = Extract<PreviewGuestSaveResult, { status: "preview" }>;
type PreflightStatus =
  | "loading"
  | "preview"
  | "no_local_draft"
  | "refused"
  | "unauthenticated"
  | "identity_refused"
  | "life_story_too_long"
  | "failed"
  | "transferring";

const DATE_LOCALES: Record<Language, string> = {
  fr: "fr-FR",
  en: "en-GB",
  es: "es-ES",
};

function deadline(iso: string | null, language: Language): string | null {
  if (iso === null) return null;
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return null;
  return new Intl.DateTimeFormat(DATE_LOCALES[language], {
    dateStyle: "long",
    timeZone: "Europe/Paris",
  }).format(value);
}

/**
 * QG 017 — the connected account and the database preview are shown before
 * any new durable transfer. The sole automatic path is `resume`: the database
 * has proved that this exact local transfer already exists, so its interrupted
 * work can continue without creating or re-anchoring anything.
 */
export function GuestDraftTransfer({
  account,
  accountEmail,
  fromSpace = false,
  fallbackLanguage = DURABLE_SAVE_FALLBACK_LANGUAGE,
}: {
  /** UX-F (F09) — the account shown: the draft is saved in this one only. */
  account: string;
  accountEmail: string;
  /** The draft is one of that account's; otherwise the browser's guest draft. */
  fromSpace?: boolean;
  fallbackLanguage?: Language;
}) {
  const router = useRouter();
  const initialized = useRef(false);
  const storeRef = useRef<ReturnType<typeof createIndexedDbGuestDraftV3Store> | null>(null);
  // The guest draft becomes the account's once its save has begun.
  const [owned, setOwned] = useState(fromSpace);
  const [language, setLanguage] = useState<Language>(fallbackLanguage);
  const [status, setStatus] = useState<PreflightStatus>("loading");
  const [preview, setPreview] = useState<SavePreview | null>(null);
  const [progress, setProgress] = useState<GuestTransferProgress>({ phase: "starting" });
  const [result, setResult] = useState<GuestTransferRunResult | null>(null);
  const [changingAccount, setChangingAccount] = useState(false);
  const [changeAccountFailed, setChangeAccountFailed] = useState(false);

  const run = useCallback(async () => {
    setStatus("transferring");
    setResult(null);
    // The store of the preview shown: this draft, and no other, is saved then removed.
    const store = (storeRef.current ??= createIndexedDbGuestDraftV3Store(owned ? account : null));
    const outcome = await runGuestDraftTransfer({
      readLocalDraft: () => store.read(),
      readLocalPhoto: async (localId) => {
        const read = await store.readPhoto(localId);
        return read.ok ? read.asset : null;
      },
      clearLocalDraft: async () => {
        await store.clear();
      },
      begin: async (draft) => {
        const started = await beginGuestDraftTransferAction(draft, account);
        if (started.status === "ready" && !owned && (await store.claim(account)).ok) {
          setOwned(true);
          // A reload resumes the save where the draft now is.
          window.history.replaceState(window.history.state, "", durableSaveHref(draft.language ?? fallbackLanguage, true));
        }
        return started;
      },
      upload: (memorialId, purpose, file) =>
        purpose === "hero"
          ? uploadAuthenticatedGalleryPhoto(
              file,
              (type) => reserveHeroPhotoUploadAction(memorialId, type),
              (mediaId) => finalizeHeroPhotoUploadAction(memorialId, mediaId),
            )
          : uploadAuthenticatedGalleryPhoto(
              file,
              (type) => reserveGalleryPhotoUploadAction(memorialId, type),
              (mediaId) => finalizeGalleryPhotoUploadAction(memorialId, mediaId),
            ),
      record: (transferKey, localId, mediaId, purpose) =>
        recordGuestTransferPhotoAction(transferKey, localId, mediaId, purpose),
      commit: (draft) => commitGuestDraftTransferAction(draft, account),
      onProgress: setProgress,
    });
    setResult(outcome);
    if (outcome.status === "done") {
      router.replace(`/builder/${outcome.memorialId}?sauvegarde=1`);
      return;
    }
    setStatus("preview");
  }, [account, fallbackLanguage, owned, router]);

  const loadPreview = useCallback(async () => {
    setStatus("loading");
    setResult(null);
    setPreview(null);
    const store = (storeRef.current = createIndexedDbGuestDraftV3Store(owned ? account : null));
    let read: Awaited<ReturnType<typeof store.read>>;
    try {
      read = await store.read();
    } catch {
      setStatus("failed");
      return;
    }
    if (read.status === "empty") {
      setStatus("no_local_draft");
      return;
    }
    if (read.status !== "ready") {
      setStatus("failed");
      return;
    }

    const draftLanguage = read.draft.language ?? fallbackLanguage;
    setLanguage(draftLanguage);
    let outcome: PreviewGuestSaveResult;
    try {
      outcome = await previewGuestDraftSaveAction(serializableGuestDraft(read.draft), account);
    } catch {
      setStatus("failed");
      return;
    }

    if (outcome.status === "preview") {
      setPreview(outcome);
      if (outcome.outcome === "resume") {
        await run();
        return;
      }
      setStatus("preview");
      return;
    }
    setStatus(
      outcome.status === "unauthenticated"
        ? "unauthenticated"
        : outcome.status === "identity_refused" || outcome.status === "life_story_too_long"
          ? outcome.status
          : "refused",
    );
  }, [account, fallbackLanguage, owned, run]);

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    void loadPreview();
  }, [loadPreview]);

  async function changeAccount() {
    if (changingAccount) return;
    setChangingAccount(true);
    setChangeAccountFailed(false);
    // A refused or lost answer frees the command again, and says so.
    const signedOut = await signOutGuestDraftAccountAction().catch(() => ({ ok: false }));
    if (!signedOut.ok) {
      setChangeAccountFailed(true);
      setChangingAccount(false);
      return;
    }
    router.replace(`/brouillon/sauvegarder?langue=${language}`);
    router.refresh();
  }

  // An account's own draft is saved in no other one.
  const changeAccountControl = status !== "transferring" && !owned ? (
    <>
      <button
        type="button"
        className={styles.secondary}
        disabled={changingAccount}
        aria-busy={changingAccount || undefined}
        onClick={() => void changeAccount()}
      >
        <PendingActionLabel pending={changingAccount} pendingLabel={translate(language, "durableSave.changingAccount")}>
          {translate(language, "durableSave.changeAccount")}
        </PendingActionLabel>
      </button>
      {changeAccountFailed ? (
        <p role="alert" className={styles.alert}>{translate(language, "durableSave.changeAccountFailed")}</p>
      ) : null}
    </>
  ) : null;

  const backHref = owned ? SPACE_CREATION_HREF : GUEST_CREATION_HREF;
  let content;
  if (status === "loading") {
    content = (
      <div className={styles.text}>
        <PendingActionLabel pending pendingLabel={translate(language, "durableSave.previewing")}>{null}</PendingActionLabel>
        <Skeleton className={styles.silhouette} />
      </div>
    );
  } else if (status === "transferring" || result?.status === "done") {
    const text =
      progress.phase === "photos" && progress.total > 0
        ? translateWith(language, "durableSave.uploadingPhotos", { done: progress.done, total: progress.total })
        : translate(language, "durableSave.transferring");
    content = (
      <p className={styles.text} data-guest-transfer="running">
        <PendingActionLabel pending pendingLabel={text}>{null}</PendingActionLabel>
      </p>
    );
  } else if (result !== null) {
    content = resultContent(result, language, preview, run, backHref);
  } else if (status === "no_local_draft") {
    content = (
      <div data-guest-transfer="no-local-draft">
        <p className={styles.text}>{translate(language, "durableSave.noLocalDraft")}</p>
        <div className={styles.actions}>
          <WaitingLink className={styles.secondary} href="/owner" pendingLabel={translate(language, "common.pleaseWait")}>
            {translate(language, "durableSave.openExisting")}
          </WaitingLink>
          <WaitingLink className={styles.secondary} href={backHref} pendingLabel={translate(language, "common.pleaseWait")}>
            {translate(language, "durableSave.backToBuilder")}
          </WaitingLink>
        </div>
      </div>
    );
  } else if (status === "unauthenticated") {
    content = (
      <div data-guest-transfer="unauthenticated">
        <p className={styles.text}>{translate(language, "durableSave.signInAgain")}</p>
        <WaitingLink className={styles.primary} href={durableSaveHref(language, owned)} pendingLabel={translate(language, "common.pleaseWait")}>
          {translate(language, "durableSave.submit")}
        </WaitingLink>
      </div>
    );
  } else if (status === "failed") {
    content = <Failure language={language} retry={loadPreview} backHref={backHref} />;
  } else if (status === "life_story_too_long") {
    content = <LifeStoryTooLong language={language} backHref={backHref} />;
  } else if (status === "refused" || status === "identity_refused") {
    content = (
      <div data-guest-transfer="preview-refused">
        <p role="alert" className={styles.alert}>{translate(language, "durableSave.previewRefused")}</p>
        <div className={styles.actions}>
          <button type="button" className={styles.primary} onClick={() => void loadPreview()}>
            {translate(language, "durableSave.retry")}
          </button>
        </div>
      </div>
    );
  } else if (preview?.outcome === "limit_reached") {
    content = <LimitReached language={language} max={preview.maxFreeDrafts} />;
  } else if (preview !== null) {
    const draftUntil = deadline(preview.freeDraftUntil, language);
    const publishUntil = deadline(preview.freePublishUntil, language);
    content = (
      <section className={styles.notice} data-guest-transfer="preview" data-preview-outcome={preview.outcome}>
        {preview.outcome === "resume" ? (
          <p className={styles.text}>{translate(language, "durableSave.resumeAlreadySaved")}</p>
        ) : null}
        {draftUntil !== null ? (
          <p className={styles.text}>{translateWith(language, "durableSave.createDraftUntil", { date: draftUntil })}</p>
        ) : null}
        <p className={styles.text}>
          {publishUntil !== null
            ? translateWith(language, "durableSave.freePublicationAvailable", { date: publishUntil })
            : translate(language, "durableSave.freePublicationUnavailable")}
        </p>
        <p className={styles.text}>
          {translateWith(language, "durableSave.activeDraftCount", {
            count: preview.activeFreeDrafts + (preview.outcome === "create" ? 1 : 0),
            max: preview.maxFreeDrafts,
          })}
        </p>
        {preview.outcome === "create" ? (
          <div className={styles.actions}>
            <button type="button" className={styles.primary} onClick={() => void run()}>
              {translate(language, "common.continue")}
            </button>
          </div>
        ) : null}
      </section>
    );
  }

  return (
    <div lang={language} data-guest-transfer-account="">
      <p className={styles.text} data-account-email="">
        <strong>{translateWith(language, "durableSave.connectedAccount", { email: accountEmail })}</strong>
      </p>
      {content}
      {changeAccountControl !== null ? <div className={styles.actions}>{changeAccountControl}</div> : null}
    </div>
  );
}

function LimitReached({ language, max }: { language: Language; max: number }) {
  return (
    <div data-guest-transfer="limit-reached">
      <p role="alert" className={styles.alert}>
        {translateWith(language, "durableSave.limitReached", { max })}
      </p>
      <div className={styles.actions}>
        <WaitingLink className={styles.primary} href={`/owner?langue=${language}`} pendingLabel={translate(language, "common.pleaseWait")}>
          {translate(language, "durableSave.openExisting")}
        </WaitingLink>
      </div>
    </div>
  );
}

/** 13-B.06 — nothing was created; the family shortens its text itself. */
function LifeStoryTooLong({ language, backHref }: { language: Language; backHref: string }) {
  return (
    <div data-guest-transfer="life-story-too-long">
      <p role="alert" className={styles.alert}>
        {translateWith(language, "durableSave.lifeStoryTooLong", {
          max: formatCount(LIFE_STORY_CHAPTER_MAX, language),
        })}
      </p>
      <div className={styles.actions}>
        <WaitingLink className={styles.primary} href={backHref} pendingLabel={translate(language, "common.pleaseWait")}>
          {translate(language, "durableSave.backToBuilder")}
        </WaitingLink>
      </div>
    </div>
  );
}

function Failure({ language, retry, backHref, storage = false }: { language: Language; retry: () => Promise<void>; backHref: string; storage?: boolean }) {
  return (
    <div data-guest-transfer="failed">
      <p role="alert" className={styles.alert}>
        {translate(language, storage ? "durableSave.storageBudgetReached" : "durableSave.failed")}
      </p>
      <div className={styles.actions}>
        <button type="button" className={styles.primary} onClick={() => void retry()}>
          {translate(language, "durableSave.retry")}
        </button>
        <WaitingLink className={styles.secondary} href={backHref} pendingLabel={translate(language, "common.pleaseWait")}>
          {translate(language, "durableSave.backToBuilder")}
        </WaitingLink>
      </div>
    </div>
  );
}

function resultContent(
  result: Exclude<GuestTransferRunResult, { status: "done" }>,
  language: Language,
  preview: SavePreview | null,
  retry: () => Promise<void>,
  backHref: string,
) {
  switch (result.status) {
    case "no_local_draft":
      return <p className={styles.text}>{translate(language, "durableSave.noLocalDraft")}</p>;
    case "active_draft_exists":
      return <LimitReached language={language} max={preview?.maxFreeDrafts ?? 3} />;
    case "unauthenticated":
      return <p className={styles.text}>{translate(language, "durableSave.signInAgain")}</p>;
    case "identity_refused":
      return <p role="alert" className={styles.alert}>{translate(language, "durableSave.previewRefused")}</p>;
    case "life_story_too_long":
      return <LifeStoryTooLong language={language} backHref={backHref} />;
    case "failed":
      return <Failure language={language} retry={retry} backHref={backHref} storage={result.reason === "storage_budget_reached"} />;
  }
}
