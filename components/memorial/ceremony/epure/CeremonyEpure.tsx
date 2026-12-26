"use client";

import type { CSSProperties } from "react";
import type { CeremonyComposition } from "@/config/ceremony-compositions";
import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import type { CeremonyContent } from "@/types/ceremony";
import {
  CEREMONY_EPURE_GEOMETRY as G,
  CEREMONY_EPURE_PAPER,
  CEREMONY_EPURE_PICTOS,
  CEREMONY_EPURE_SPRIG,
  type CeremonyEpureCard,
} from "@/config/ceremony-epure-tokens";
import { CeremonyCultural } from "../cultural/CeremonyCultural";
import { CeremonyHeart, CeremonySheet } from "../sheet/CeremonySheet";
import styles from "./CeremonyEpure.module.css";

/**
 * 13-L4 — Cérémonie Épure Light (package 13-C08, validated Masters).
 *
 * The functional engine is CeremonyV2's, unchanged: the same
 * `content.ceremony`, read by the same adapter, and the same rules —
 *   - « Date et heure » exists with `date` and/or `time`;
 *   - « Lieu de la cérémonie » with `venueName` and/or `address`, the map
 *     link only with an address (Google Maps search on what the family
 *     wrote, `ceremonyMapUrl`);
 *   - « Le déroulement » with at least one moment (the time column only
 *     when one moment has a time);
 *   - « Informations pratiques » with `access` and/or `note`.
 * No ghost cartouche. The family's texts are drawn as written; HERITAGE's
 * texts (kicker, title, introduction, labels, link, closing) are the V2
 * i18n keys, FR/EN/ES.
 *
 * Drawing: Mobile stacks the cartouches (date and place with the picto
 * above, centred; programme and practical with the picto on the left);
 * Desktop lays them in two columns of equal row height, the last odd one
 * centred. `skinVariant` is accepted for the shared contract and ignored:
 * Épure is Light only.
 */

export interface CeremonyEpureProps {
  ceremony: CeremonyContent;
  language: Language;
  skinVariant: SkinVariant;
  /** `"page"` → title `<h1>`, cartouches `<h2>`; `"section"` → `<h2>`, `<h3>`. */
  headingLevel?: "page" | "section";
  /** 13-B.05 — the cultural composition; absent for the universal ceremony. */
  composition?: CeremonyComposition | null;
}

function geometryVars(): CSSProperties {
  const vars: Record<string, number> = {};
  for (const [format, prefix] of [
    ["mobile", "m"],
    ["desktop", "d"],
  ] as const) {
    for (const [key, value] of Object.entries(G[format])) {
      if (typeof value === "number") vars[`--${prefix}-${key}`] = value;
    }
  }
  return vars as CSSProperties;
}

const GEOMETRY_VARS = geometryVars();

function pictoVars(card: CeremonyEpureCard): CSSProperties {
  const picto = CEREMONY_EPURE_PICTOS[card];
  return { "--pw": picto.width, "--ph": picto.height } as CSSProperties;
}

function Picto({ card }: { card: CeremonyEpureCard }) {
  const picto = CEREMONY_EPURE_PICTOS[card];
  return (
    // eslint-disable-next-line @next/next/no-img-element -- decorative Studio picto, fixed box
    <img
      className={styles.picto}
      src={picto.src}
      alt=""
      aria-hidden="true"
      width={picto.width}
      height={picto.height}
      decoding="async"
    />
  );
}

function sprig(after: "time" | "date") {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- decorative Studio ornament, fixed size
    <img
      className={styles.sprig}
      src={CEREMONY_EPURE_SPRIG.src}
      alt=""
      aria-hidden="true"
      width={CEREMONY_EPURE_SPRIG.width}
      height={CEREMONY_EPURE_SPRIG.height}
      data-after={after}
      decoding="async"
    />
  );
}

const STACKED: readonly CeremonyEpureCard[] = ["dateTime", "place"];

export function CeremonyEpure({ ceremony, language, headingLevel = "page", composition }: CeremonyEpureProps) {
  if (composition) {
    return <CeremonyCultural ceremony={ceremony} language={language} headingLevel={headingLevel} composition={composition} />;
  }
  return (
    <CeremonySheet
      ceremony={ceremony}
      language={language}
      headingLevel={headingLevel}
      testId="ceremony-epure"
      paper={CEREMONY_EPURE_PAPER}
      styles={styles}
      geometry={GEOMETRY_VARS}
      cardClassName={(card) => `${styles.card} ${STACKED.includes(card) ? styles.stacked : styles.row}`}
      cardStyle={pictoVars}
      picto={(card) => <Picto card={card} />}
      sprig={sprig}
      separator={<CeremonyHeart className={styles.heart} />}
      // Desktop labels hold one line: tracking 0.20 em reduced down to 0.08 em,
      // then two lines (the Master's harmonised capitals, contract § 3).
      labelTracking={{ nominal: 0.2, min: 0.08 }}
    />
  );
}
