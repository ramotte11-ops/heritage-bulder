import type { CSSProperties } from "react";
import type { Language } from "@/config/languages";
import type { HeroContent } from "@/types/hero";
import type { DeathNoticeContent } from "@/types/death-notice";
import {
  DEATH_NOTICE_CELLS,
  DEATH_NOTICE_CULTURAL_ORDER,
  deathNoticeCulturalColumns,
  deathNoticeCulturalVars,
  type DeathNoticeCell,
  type DeathNoticeComposition,
} from "@/config/death-notice-compositions";
import { CulturalInscriptionLayer } from "@/components/memorial/hero/CulturalInscriptionLayer";
import { decorLayers } from "@/lib/memorial/decor/decor-layers";
import { DeathNoticeSheet } from "../sheet/DeathNoticeSheet";
import { HeartSeparator } from "../sheet/HeartSeparator";
import styles from "./DeathNoticeCultural.module.css";

/**
 * 13-B.04 — the look of a cultural Avis de décès: the shared sheet (fields,
 * order, long texts, extensible paper) with a composition's paper, inks and
 * ornaments. Reached only through the collection's renderer
 * (`DeathNoticeV2`, `DeathNoticeEpure`), never chosen by itself.
 */

const cell = (name: DeathNoticeCell, collection: DeathNoticeComposition["collection"] = "intemporel") =>
  ({ "--cell": DEATH_NOTICE_CELLS[collection].indexOf(name) }) as CSSProperties;

/** The precisions come first, in the same cells, in both collections. */
const PRECISIONS = DEATH_NOTICE_CULTURAL_ORDER.map((field) => ({
  field,
  picto: <span className={styles.picto} style={cell(field)} aria-hidden="true" />,
}));

const GEOMETRY = {
  intemporel: deathNoticeCulturalVars("intemporel"),
  epure: deathNoticeCulturalVars("epure"),
} as const;

const DESKTOP_WIDTH = 1672;
const DESKTOP_HEIGHT = 941;

export function DeathNoticeCultural({
  hero,
  deathNotice,
  language,
  headingLevel = "page",
  composition,
}: {
  hero: HeroContent;
  deathNotice: DeathNoticeContent;
  language: Language;
  headingLevel?: "page" | "section";
  composition: DeathNoticeComposition;
}) {
  const { collection, ink, sprites } = composition;
  const vars = {
    ...GEOMETRY[collection],
    ...decorLayers({ "--m-sprite": `url(${sprites.mobile.src})`, "--d-sprite": `url(${sprites.desktop.src})` }),
    "--m-cells": sprites.mobile.cells,
    "--d-cells": sprites.desktop.cells,
    "--ink-name": ink.name,
    "--ink-text": ink.text,
    "--ink-label": ink.label,
    "--ink-accent": ink.accent,
    "--ink-rule": ink.rule,
    "--epure-separator-rule": ink.accent,
    "--epure-separator-heart": ink.name,
  } as CSSProperties;

  return (
    <DeathNoticeSheet
      hero={hero}
      deathNotice={deathNotice}
      language={language}
      headingLevel={headingLevel}
      testId="death-notice-cultural"
      skin={collection}
      skinVariant={composition.variant}
      paper={composition.paper}
      styles={styles}
      geometry={vars}
      precisions={PRECISIONS}
      columns={(count) => deathNoticeCulturalColumns(collection, count)}
      titleOrnament={
        <span className={styles.titleOrnament} aria-hidden="true">
          <span className={styles.ornament} style={cell("title", collection)} />
        </span>
      }
      separator={
        collection === "epure" ? (
          <HeartSeparator styles={styles} />
        ) : (
          <span className={styles.symbolSeparator} aria-hidden="true">
            <span className={styles.ornament} style={cell("symbol")} />
          </span>
        )
      }
      layer={
        composition.collection === "intemporel" && composition.inscription !== null ? (
          <div className={styles.inscription}>
            <CulturalInscriptionLayer
              inscription={composition.inscription}
              ink={composition.inscriptionInk}
              box={{
                leftPct: (composition.inscriptionAt[0] / DESKTOP_WIDTH) * 100,
                topPct: (composition.inscriptionAt[1] / DESKTOP_HEIGHT) * 100,
                widthPct: (composition.inscriptionAt[2] / DESKTOP_WIDTH) * 100,
              }}
            />
          </div>
        ) : null
      }
      data={{ "data-composition": composition.id, "data-collection": collection }}
    />
  );
}
