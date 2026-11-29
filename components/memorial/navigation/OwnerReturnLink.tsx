import Link from "next/link";
import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import { translate } from "@/lib/i18n/translate";
import styles from "./OwnerReturnLink.module.css";

/**
 * A fixed, out-of-flow way back to the signed-in family's space.
 * Authorization is intentionally not performed here: the Server Component
 * route renders this component only after its private, fail-closed check.
 */
export function OwnerReturnLink({
  href,
  language,
  skinVariant,
}: {
  href: string;
  language: Language;
  skinVariant: SkinVariant;
}) {
  const label = translate(language, "flowPause.backToSpace");

  return (
    <Link
      href={href}
      prefetch={false}
      className={styles.link}
      data-owner-return=""
      data-variant={skinVariant}
      aria-label={label}
    >
      <svg className={styles.arrow} viewBox="0 0 24 24" aria-hidden="true">
        <path d="M14.5 5 7.5 12l7 7M8 12h10" />
      </svg>
      <span>{label}</span>
    </Link>
  );
}
