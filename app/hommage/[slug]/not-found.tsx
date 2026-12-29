import { headers } from "next/headers";
import Link from "next/link";
import { BuilderBrand } from "@/components/builder/BuilderChrome";
import { inter } from "@/components/builder/fonts";
import { isLanguage, type Language } from "@/config/languages";
import { translate } from "@/lib/i18n/translate";
import { FAMILY_SPACE_PATH } from "@/lib/builder/family-space";
import styles from "./not-found.module.css";

/** The visitor's own language: the tribute's would say that it exists. */
async function visitorLanguage(): Promise<Language> {
  const accepted = (await headers()).get("accept-language") ?? "";
  return accepted.split(",").map((part) => part.trim().slice(0, 2).toLowerCase()).find(isLanguage) ?? "fr";
}

/**
 * 09-Q — what a QR code or an address shows when the tribute does not answer.
 * One page for unknown, withdrawn, expired and deleted tributes: nothing can
 * be deduced from it. No commercial message; the way to the family space is
 * the same for everyone.
 */
export default async function TributeNotFound() {
  const language = await visitorLanguage();
  return (
    <main data-heritage-builder="" className={`${styles.gone} ${inter.variable}`} lang={language} data-tribute-gone="">
      <div className={styles.brand}><BuilderBrand /></div>
      <h1 className={styles.title}>{translate(language, "gone.title")}</h1>
      <p className={styles.text}>{translate(language, "gone.text")}</p>
      <Link href={FAMILY_SPACE_PATH} prefetch={false} className={styles.owner}>{translate(language, "gone.owner")}</Link>
    </main>
  );
}
