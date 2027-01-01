"use client";

import Link from "@/components/navigation/IntentLink";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Language } from "@/config/languages";
import { translate } from "@/lib/i18n/translate";
import { publicTributeUrl } from "@/lib/memorial/public/public-tribute-url";
import styles from "./publication.module.css";

type CopyState = "idle" | "copied" | "fallback";

// The device's share sheet never changes while the page lives: no subscription.
const subscribeNever = () => () => {};
const deviceCanShare = () => typeof navigator.share === "function";
const serverCanShare = () => false;

/**
 * T2-UX (UX-10) — after the publication: see the public tribute (in a new
 * tab, so the private Builder stays open), copy its address, share it where
 * the device offers a native share sheet, go back to the family space — and,
 * kept as it was, « Retour à la création ».
 *
 * Nothing is announced before it has happened: « Adresse copiée » appears
 * only once the clipboard write has resolved. Without a clipboard (or when
 * it refuses), the full address is shown, selectable, instead. « Partager »
 * exists only where `navigator.share` does, checked after mount so the
 * server render never promises it.
 */
export function PublishedActions({
  language,
  publicSlug,
  onBackToCreation,
}: {
  language: Language;
  /** Absent until the server has confirmed the public address. */
  publicSlug: string | null;
  onBackToCreation: () => void;
}) {
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  const [copy, setCopy] = useState<CopyState>("idle");
  const canShare = useSyncExternalStore(subscribeNever, deviceCanShare, serverCanShare);
  const field = useRef<HTMLInputElement | null>(null);
  const publicPath = publicSlug === null ? null : `/hommage/${encodeURIComponent(publicSlug)}`;

  useEffect(() => {
    if (copy === "fallback") field.current?.select();
  }, [copy]);

  const absolute = () => (publicSlug === null ? "" : publicTributeUrl(publicSlug));

  const copyAddress = async () => {
    setCopy("idle");
    const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
    if (clipboard === undefined || typeof clipboard.writeText !== "function") {
      setCopy("fallback");
      return;
    }
    try {
      await clipboard.writeText(absolute());
      setCopy("copied");
    } catch {
      setCopy("fallback");
    }
  };

  const share = async () => {
    try {
      await navigator.share({ url: absolute() });
    } catch (error) {
      // The family closed the share sheet: nothing to say. Anything else: the address, to copy by hand.
      if (!(error instanceof DOMException && error.name === "AbortError")) setCopy("fallback");
    }
  };

  return (
    <div className={styles.publishedActions} data-published-actions="">
      {publicPath !== null ? (
        <div className={styles.publishedPrimary}>
          <a href={publicPath} target="_blank" rel="noopener noreferrer" className={styles.primary} data-published-view="">
            {t("publish.viewTribute")}
            <span className={styles.srOnly}> {t("publish.newTab")}</span>
          </a>
          <button type="button" className={styles.ghost} onClick={copyAddress} data-published-copy="">
            {t("publish.copyAddress")}
          </button>
          {canShare ? (
            <button type="button" className={styles.ghost} onClick={share} data-published-share="">
              {t("publish.share")}
            </button>
          ) : null}
        </div>
      ) : null}

      <p className={styles.publishedStatus} role="status" aria-live="polite" data-published-copy-state={copy}>
        {copy === "copied" ? t("publish.addressCopied") : copy === "fallback" ? t("publish.copyFallback") : ""}
      </p>
      {copy === "fallback" && publicPath !== null ? (
        <label className={styles.publishedAddress}>
          <span className={styles.srOnly}>{t("publish.addressLabel")}</span>
          <input
            ref={field}
            type="text"
            readOnly
            value={absolute()}
            onFocus={(event) => event.currentTarget.select()}
            data-published-address=""
          />
        </label>
      ) : null}

      <div className={styles.publishedSecondary}>
        <Link href="/owner" className={styles.link} data-published-space="">
          {t("publish.backToSpace")}
        </Link>
        <button type="button" className={styles.link} onClick={onBackToCreation} data-published-back="">
          {t("preview.backToCreation")}
        </button>
      </div>
    </div>
  );
}
