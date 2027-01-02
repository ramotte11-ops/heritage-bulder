import Link from "@/components/navigation/IntentLink";
import type { Language } from "@/config/languages";
import type { TributeSharing } from "@/lib/adapters/owned-memorial-list-repository";
import { resumePath } from "@/lib/builder/guided-flow/resume-welcome";
import { dayInWords } from "@/lib/i18n/format-day";
import { translate, translateWith } from "@/lib/i18n/translate";
import type { FamilyTributePhoto } from "@/lib/owner/load-tribute-photos";
import { qrFileName, qrPath, sharePath } from "@/lib/owner/sharing-paths";
import { CalendarIcon, CheckIcon } from "../FamilyIcons";
import { QrDownload } from "./QrDownload";
import { ShareCard } from "./ShareCard";
import { TributeQrImage } from "./TributeQrImage";
import styles from "./TributeSharing.module.css";

/**
 * 09-Q — « Son souvenir continue de vivre. »: the page a first publication
 * leads to. Everything is read from the server: reloaded, reopened or reached
 * twice, it says the same thing and holds nothing that could publish again.
 */
export function PublishedMoment({ language, memorialId, name, sharing, photo, spaceHref }: {
  language: Language;
  memorialId: string;
  name: string;
  sharing: TributeSharing;
  photo: FamilyTributePhoto | null;
  spaceHref: string;
}) {
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  const date = dayInWords(language, sharing.until);
  return (
    <div className={styles.moment} data-tribute-published="">
      <div className={styles.lead}>
        {photo ? (
          <div className={styles.portrait}>
            {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL of the private bucket */}
            <img
              src={photo.readUrl}
              alt=""
              className={photo.frame ? undefined : styles.cover}
              style={photo.frame ? {
                left: `${photo.frame.leftPercent}%`, top: `${photo.frame.topPercent}%`,
                width: `${photo.frame.widthPercent}%`, height: `${photo.frame.heightPercent}%`,
              } : undefined}
            />
          </div>
        ) : null}
        <p className={styles.status}><CheckIcon />{t("published.status")}</p>
        <h1 className={styles.title}>{t("published.title")}</h1>
        <p className={styles.text}>{translateWith(language, "published.text", { name })}</p>
        <Link className={styles.primary} href={`/hommage/${encodeURIComponent(sharing.publicSlug)}`} prefetch={false} data-published-view="">
          {t("published.view")}
        </Link>
        {date ? <p className={styles.until}><CalendarIcon />{translateWith(language, "published.until", { date })}</p> : null}
      </div>
      <div className={styles.stack}>
        <ShareCard language={language} publicSlug={sharing.publicSlug} name={name} />
        <section className={styles.card} aria-labelledby="published-qr">
          <div className={styles.qrRow}>
            <TributeQrImage publicSlug={sharing.publicSlug} label={translateWith(language, "qr.alt", { name })} />
            <div className={styles.stack}>
              <h2 id="published-qr" className={styles.cardTitle}>{t("qr.title")}</h2>
              <p className={styles.cardText}>{t("qr.text")}</p>
            </div>
          </div>
          {/* La date avant le téléchargement, dans l'ordre de lecture aussi. */}
          {date ? (
            <p className={`${styles.hint} ${styles.centered}`} data-qr-until="">
              {translateWith(language, sharing.premium ? "qr.short" : "qr.shortFree", { date })}
            </p>
          ) : null}
          <QrDownload language={language} href={qrPath(memorialId, "png")} fileName={qrFileName(sharing.publicSlug, "png")} wide />
          <Link className={`${styles.quiet} ${styles.more}`} href={sharePath(memorialId)}>{t("qr.more")}</Link>
        </section>
        <div className={styles.quietRow}>
          <div className={styles.links}>
            <Link className={styles.quiet} href={resumePath(`/builder/${encodeURIComponent(memorialId)}`)}>{t("published.enrich")}</Link>
            <Link className={styles.quiet} href={spaceHref}>{t("owner.backToSpace")}</Link>
          </div>
          <p className={styles.hint}>{t("published.enrichNote")}</p>
        </div>
      </div>
    </div>
  );
}
