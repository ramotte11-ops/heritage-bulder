import { cormorantGaramond, ebGaramond, ebGaramondItalic, inter, offeringsMediumSerif } from "@/components/builder/fonts";
import styles from "./publication.module.css";

/**
 * The publication surface's class names, readable from a Server Component.
 *
 * `publication-parts.tsx` is a client module (`"use client"`): a Server
 * Component that imports a plain function from it receives a client
 * reference, and calling it throws at render time ("Attempted to call
 * surfaceClass() from the server"). The server pages that frame the
 * commercial screens (`/activate`, `/owner/cle`) import from here instead;
 * `publication-parts.tsx` re-exports both names for its client consumers.
 */

/** Typographies de l'hommage, appliquées comme le font ses rubriques. */
export const PUBLICATION_FONTS = [cormorantGaramond, ebGaramond, ebGaramondItalic, inter, offeringsMediumSerif]
  .map((font) => font.variable)
  .join(" ");

export function surfaceClass(extra?: string): string {
  return [styles.surface, PUBLICATION_FONTS, extra].filter(Boolean).join(" ");
}
