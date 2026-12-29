"use client";

import { useState, type MouseEvent } from "react";
import type { Language } from "@/config/languages";
import { PendingActionLabel } from "@/components/builder/PendingActionLabel";
import { translate } from "@/lib/i18n/translate";
import { CheckIcon, DownloadIcon } from "../FamilyIcons";
import styles from "./TributeSharing.module.css";

/**
 * 09-Q — one QR code file. A plain link to the server route, which alone
 * decides who receives what; with JavaScript the file is fetched first, so
 * that « prêt dans vos téléchargements » is only said once it is really there.
 */
export function QrDownload({ language, href, fileName, label, wide = false }: {
  language: Language;
  href: string;
  fileName: string;
  /** What the visible words do not say, for a list of several files. */
  label?: string;
  wide?: boolean;
}) {
  const [state, setState] = useState<"idle" | "pending" | "ready" | "failed">("idle");
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);

  async function download(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    if (state === "pending") return;
    setState("pending");
    try {
      const response = await fetch(href, { cache: "no-store", credentials: "same-origin" });
      if (!response.ok || !(response.headers.get("content-type") ?? "").startsWith("image/")) throw new Error("not the file");
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setState("ready");
    } catch {
      setState("failed");
    }
  }

  return (
    <>
      <a className={wide ? styles.wide : styles.get} href={href} download={fileName} onClick={(event) => void download(event)} aria-label={label}
        aria-busy={state === "pending" || undefined} data-qr-download="">
        <DownloadIcon className={styles.rowIcon} />
        <PendingActionLabel pending={state === "pending"} pendingLabel={t("common.pleaseWait")}>
          {t(wide ? "qr.download" : "qr.get")}
        </PendingActionLabel>
      </a>
      <p role="status" className={state === "failed" ? `${styles.failed} ${styles.outcome}` : `${styles.said} ${styles.outcome}`} data-qr-download-state={state}>
        {state === "ready" ? <><CheckIcon />{t("qr.downloaded")}</> : state === "failed" ? t("qr.failed") : null}
      </p>
    </>
  );
}
