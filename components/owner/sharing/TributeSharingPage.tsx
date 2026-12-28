import Link from "next/link";
import type { Language } from "@/config/languages";
import type { TributeSharing } from "@/lib/adapters/owned-memorial-list-repository";
import { dayInWords } from "@/lib/i18n/format-day";
import { translate, translateWith } from "@/lib/i18n/translate";
import { qrFileName, qrPath } from "@/lib/owner/sharing-paths";
import { CheckIcon } from "../FamilyIcons";
import { QrDownload } from "./QrDownload";
import { ShareCard } from "./ShareCard";
import { TributeQrImage } from "./TributeQrImage";
import styles from "./TributeSharing.module.css";

const STATE_KEYS = { online: "sharePage.published", private: "sharePage.private", ended: "sharePage.ended" } as const;

/**
 * 09-Q — « Partager mon hommage »: the address and its QR code, for as long as
 * the tribute exists. Private or over, they are kept and the page says what
 * they lead to; sharing itself waits for the tribute to be online. No
 * photograph: the card of the family space already carries it (décision PO).
 */
export function TributeSharingPage({ language, memorialId, name, sharing }: {
  language: Language;
  memorialId: string;
  name: string;
  sharing: TributeSharing;
}) {
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  const { publicSlug, state, premium } = sharing;
  const online = state === "online";
  const date = dayInWords(language, sharing.until);
  return (
    <div className={styles.page} data-tribute-sharing={state}>
      <div className={styles.line}>
        <span className={styles.badge} data-off={online ? undefined : ""}>{online && <CheckIcon />}{t(STATE_KEYS[state])}</span>
        {premium ? <span className={styles.mark}>{t("owner.premiumMark")}</span> : <span>{t("sharePage.free")}</span>}
        {state !== "ended" && date ? <span data-sharing-until="">{translateWith(language, "sharePage.until", { date })}</span> : null}
      </div>
      {state === "private" ? <p className={styles.notice}>{t("sharePage.withdrawn")}</p> : null}
      {state === "ended" && date ? <p className={styles.notice}>{translateWith(language, "sharePage.expired", { date })}</p> : null}
      {online && (
        <div className={styles.stack}>
          <ShareCard language={language} publicSlug={publicSlug} name={name} />
          <Link className={styles.wide} href={`/hommage/${encodeURIComponent(publicSlug)}`} prefetch={false}>{t("published.view")}</Link>
        </div>
      )}
      <section className={styles.card} aria-labelledby="sharing-qr">
        <h2 id="sharing-qr" className={styles.cardTitle}>{t("qr.title")}</h2>
        <TributeQrImage publicSlug={publicSlug} label={translateWith(language, "qr.alt", { name })} large />
        {online && <p className={styles.cardText}>{t("qr.text")}</p>}
        <div className={styles.format}>
          <div>
            <p className={styles.formatName}>{t("qr.png")}</p>
            <p className={styles.formatNote}>{t("qr.pngNote")}</p>
          </div>
          <QrDownload language={language} href={qrPath(memorialId, "png")} fileName={qrFileName(publicSlug, "png")} label={`${t("qr.get")} — ${t("qr.png")}`} />
        </div>
        <div className={styles.format} data-qr-svg={premium ? "available" : "premium-only"}>
          <div>
            <p className={styles.formatName}>{t("qr.svg")}</p>
            <p className={styles.formatNote}>{t(premium ? "qr.svgNote" : "qr.svgPremium")}</p>
          </div>
          {premium && (
            <QrDownload language={language} href={qrPath(memorialId, "svg")} fileName={qrFileName(publicSlug, "svg")} label={`${t("qr.get")} — ${t("qr.svg")}`} />
          )}
        </div>
        {state !== "ended" && (
          <p className={styles.before} data-qr-before={premium ? "premium" : "free"}>
            <strong>{t("qr.before")}</strong>
            {date ? translateWith(language, premium ? "qr.beforeText" : "qr.beforeFree", { date }) : t("qr.beforeOpen")}
          </p>
        )}
      </section>
    </div>
  );
}
