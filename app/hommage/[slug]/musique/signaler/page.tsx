import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { BuilderBrand } from "@/components/builder/BuilderChrome";
import { inter } from "@/components/builder/fonts";
import { isLanguage, type Language } from "@/config/languages";
import { translate } from "@/lib/i18n/translate";
import { readSongReference } from "@/lib/memorial/music/song-content";
import { SONG_REPORT_CONTACT_MAX, SONG_REPORT_MESSAGE_MAX, SONG_REPORT_OUTCOMES, SONG_REPORT_REASONS } from "@/lib/memorial/music/song-reports";
import { readPublicMemorial } from "@/lib/memorial/public/read-public-memorial";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { reportSongAction } from "./actions";
import styles from "./page.module.css";

/**
 * 07-MUSIQUE — « Signaler la musique ». Un formulaire simple, sans script, à
 * part de l'hommage : l'hommage lui-même n'est jamais retiré par un
 * signalement. Un hommage introuvable ou sans musique donne le même 404.
 */
export const metadata: Metadata = {
  title: "Musique — HERITAGE",
  robots: { index: false, follow: false, nocache: true },
};

export default async function ReportSongPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const [{ slug }, { suite }] = await Promise.all([params, searchParams]);
  const read = await readPublicMemorial(createServiceRoleSupabaseClient(), slug);
  if (read.status !== "found") notFound();
  const stored = read.memorial.language;
  if (readSongReference(read.memorial.content) === null || typeof stored !== "string" || !isLanguage(stored)) notFound();
  const language: Language = stored;

  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  const outcome = SONG_REPORT_OUTCOMES.find((known) => known === suite) ?? null;
  const done = outcome === "recorded" || outcome === "limited" || outcome === "unavailable";
  return (
    <main data-heritage-builder="" className={`${styles.page} ${inter.variable}`} lang={language} data-music-report={outcome ?? "form"}>
      <div className={styles.brand}><BuilderBrand /></div>
      <h1 className={styles.title}>{t("musicReport.title")}</h1>
      {outcome === null ? null : (
        <p className={outcome === "failed" ? styles.error : styles.text} role={outcome === "failed" ? "alert" : "status"}>
          {t(`musicReport.${outcome}`)}
        </p>
      )}
      {done ? null : (
        <>
          <p className={styles.text}>{t("musicReport.intro")}</p>
          <form action={reportSongAction.bind(null, slug)} className={styles.form}>
            <fieldset className={styles.fieldset}>
              <legend className={styles.label}>{t("musicReport.reason")}</legend>
              {SONG_REPORT_REASONS.map((reason) => (
                <label key={reason} className={styles.choice}>
                  <input type="radio" name="reason" value={reason} required />
                  <span>{t(`musicReport.reason.${reason}`)}</span>
                </label>
              ))}
            </fieldset>
            <label className={styles.field}>
              <span className={styles.label}>{t("musicReport.message")}</span>
              <textarea className={styles.textarea} name="message" rows={4} maxLength={SONG_REPORT_MESSAGE_MAX} />
            </label>
            <label className={styles.field}>
              <span className={styles.label}>{t("musicReport.contact")}</span>
              <input className={styles.input} name="contact" type="email" autoComplete="email" maxLength={SONG_REPORT_CONTACT_MAX} />
            </label>
            <button type="submit" className={styles.submit}>{t("musicReport.submit")}</button>
          </form>
        </>
      )}
      {/* Rechargement complet : l'hommage public n'est jamais préparé à l'avance. */}
      <a className={styles.back} href={`/hommage/${encodeURIComponent(slug)}`}>{t("musicReport.back")}</a>
    </main>
  );
}
