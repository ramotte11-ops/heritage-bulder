import { headers } from "next/headers";
import Link from "next/link";
import { BuilderBrand } from "@/components/builder/BuilderChrome";
import { inter } from "@/components/builder/fonts";
import { isLanguage, type Language } from "@/config/languages";
import { FAMILY_SPACE_PATH } from "@/lib/builder/family-space";
import { translate } from "@/lib/i18n/translate";
import styles from "./UnavailablePage.module.css";

/** The visitor's own language: the tribute's would say that it exists. */
async function visitorLanguage(): Promise<Language> {
  const accepted = (await headers()).get("accept-language") ?? "";
  return accepted.split(",").map((part) => part.trim().slice(0, 2).toLowerCase()).find(isLanguage) ?? "fr";
}

/**
 * 09-Q — one page for everything that does not answer: `gone` for a public
 * tribute, `lost` for a page of the family space. It never says why, and the
 * way to the family space is the same for everyone. Next.js prepares it with
 * every page it stands behind: it must read nothing but the request.
 */
export async function UnavailablePage({ kind }: { kind: "gone" | "lost" }) {
  const language = await visitorLanguage();
  return (
    <main data-heritage-builder="" className={`${styles.gone} ${inter.variable}`} lang={language} data-unavailable={kind}>
      <div className={styles.brand}><BuilderBrand /></div>
      <h1 className={styles.title}>{translate(language, `${kind}.title`)}</h1>
      <p className={styles.text}>{translate(language, `${kind}.text`)}</p>
      <Link href={FAMILY_SPACE_PATH} prefetch={false} className={kind === "lost" ? styles.main : styles.link}>
        {translate(language, kind === "lost" ? "lost.back" : "gone.owner")}
      </Link>
    </main>
  );
}
