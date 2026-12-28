"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { Language } from "@/config/languages";
import { translate } from "@/lib/i18n/translate";
import { publicTributeUrl } from "@/lib/memorial/public/public-tribute-url";
import { mailShareHref, whatsappShareHref } from "@/lib/memorial/sharing/share-links";
import { ChatIcon, CheckIcon, CopyIcon, MailIcon, ShareIcon } from "../FamilyIcons";
import styles from "./TributeSharing.module.css";

// The device's share sheet never changes while the page lives: no subscription.
const subscribeNever = () => () => {};
const deviceCanShare = () => typeof navigator.share === "function";
const serverCanShare = () => false;

/**
 * 09-Q — « Transmettre à vos proches »: the permanent address, always
 * visible, then the ways to send it. HERITAGE sends nothing itself: each one
 * opens the family's own application. « Partager » only exists where the
 * device has a share sheet; « Adresse copiée » only once it is.
 */
export function ShareCard({ language, publicSlug, name }: { language: Language; publicSlug: string; name: string }) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [copy, setCopy] = useState<"idle" | "copied" | "by-hand">("idle");
  const canShare = useSyncExternalStore(subscribeNever, deviceCanShare, serverCanShare);
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  const url = publicTributeUrl(publicSlug);

  useEffect(() => {
    if (copy !== "by-hand") return;
    field.current?.focus();
    field.current?.select();
  }, [copy]);

  async function copyAddress() {
    setCopy("idle");
    try {
      await navigator.clipboard.writeText(url);
      setCopy("copied");
    } catch {
      setCopy("by-hand");
    }
  }

  async function share() {
    try {
      await navigator.share({ url });
    } catch (error) {
      // The family closed the share sheet: nothing to say.
      if (!(error instanceof DOMException && error.name === "AbortError")) setCopy("by-hand");
    }
  }

  return (
    <section className={styles.card} aria-labelledby={id} data-tribute-share-card="">
      <h2 id={id} className={styles.cardTitle}>{t("share.title")}</h2>
      <div className={styles.address}>
        <input ref={field} readOnly value={copy === "by-hand" ? url : url.replace("https://", "")} aria-label={t("share.address")}
          onFocus={(event) => event.currentTarget.select()} data-share-address="" />
        <button type="button" onClick={() => void copyAddress()} data-share-copy="">
          <CopyIcon className={styles.rowIcon} />{t("share.copy")}
        </button>
      </div>
      <p role="status" className={`${styles.said} ${styles.outcome}`} data-share-copy-state={copy}>
        {copy === "copied" ? <><CheckIcon />{t("share.copied")}</> : copy === "by-hand" ? t("share.copyByHand") : null}
      </p>
      <div className={styles.ways}>
        {canShare && (
          <button type="button" className={styles.way} onClick={() => void share()} data-share-native="">
            <ShareIcon className={styles.rowIcon} />{t("share.native")}
          </button>
        )}
        <a className={styles.way} href={whatsappShareHref(language, name, publicSlug)} target="_blank" rel="noopener noreferrer" data-share-whatsapp="">
          <ChatIcon className={styles.rowIcon} />{t("share.whatsapp")}
        </a>
        <a className={styles.way} href={mailShareHref(language, name, publicSlug)} data-share-email="">
          <MailIcon className={styles.rowIcon} />{t("share.email")}
        </a>
      </div>
    </section>
  );
}
