"use client";

import type { CSSProperties } from "react";
import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import type { DeathNoticeComposition } from "@/config/death-notice-compositions";
import type { HeroContent } from "@/types/hero";
import type { DeathNoticeContent } from "@/types/death-notice";
import {
  DEATH_NOTICE_EPURE_GEOMETRY as G,
  DEATH_NOTICE_EPURE_PAPER,
  DEATH_NOTICE_EPURE_PRECISIONS,
  DEATH_NOTICE_EPURE_SPRIG_SRC,
  deathNoticeEpureColumns,
} from "@/config/death-notice-epure-tokens";
import { DeathNoticeCultural } from "../cultural/DeathNoticeCultural";
import { HeartSeparator } from "../sheet/HeartSeparator";
import { DeathNoticeSheet } from "../sheet/DeathNoticeSheet";
import styles from "./DeathNoticeEpure.module.css";

/**
 * 13-L4 — Avis de décès Épure Light (package 13-C06, validated Masters).
 *
 * Exactly the data contract of the Intemporel V2 notice (same props, same
 * adapter read): name and dates from the Hero (`formatHeroDateRange`),
 * announcement and the five optional precisions of the Avis, title and
 * labels through i18n. The family's texts are drawn as written — no
 * quotation marks added; an absent precision disappears without leaving
 * room; rules only between rows (Mobile) or columns (Desktop) really
 * drawn. `skinVariant` is accepted for the shared contract and ignored:
 * Épure is Light only (a stored `dark` renders Épure Light).
 */

export interface DeathNoticeEpureProps {
  hero: HeroContent;
  deathNotice: DeathNoticeContent;
  language: Language;
  skinVariant: SkinVariant;
  headingLevel?: "page" | "section";
  /** 13-B.04 — the cultural composition; absent for the universal notice. */
  composition?: DeathNoticeComposition | null;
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

const PRECISIONS = DEATH_NOTICE_EPURE_PRECISIONS.map(({ field, picto }) => ({
  field,
  picto: (
    // eslint-disable-next-line @next/next/no-img-element -- decorative Studio picto, fixed box
    <img className={styles.picto} src={picto} alt="" aria-hidden="true" width={120} height={112} decoding="async" />
  ),
}));

export function DeathNoticeEpure({ composition, headingLevel = "page", ...notice }: DeathNoticeEpureProps) {
  if (composition) return <DeathNoticeCultural {...notice} headingLevel={headingLevel} composition={composition} />;
  return (
    <DeathNoticeSheet
      hero={notice.hero}
      deathNotice={notice.deathNotice}
      language={notice.language}
      headingLevel={headingLevel}
      testId="death-notice-epure"
      paper={DEATH_NOTICE_EPURE_PAPER}
      styles={styles}
      geometry={GEOMETRY_VARS}
      precisions={PRECISIONS}
      columns={deathNoticeEpureColumns}
      titleOrnament={
        // Mobile only, like the Master.
        // eslint-disable-next-line @next/next/no-img-element -- decorative Studio ornament, fixed size
        <img className={styles.sprig} src={DEATH_NOTICE_EPURE_SPRIG_SRC} alt="" aria-hidden="true" width={211} height={98} decoding="async" />
      }
      separator={<HeartSeparator styles={styles} />}
    />
  );
}
