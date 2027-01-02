"use client";

import type { CSSProperties } from "react";
import type { Language } from "@/config/languages";
import type { CeremonyContent } from "@/types/ceremony";
import {
  CEREMONY_CELLS,
  CEREMONY_CULTURAL_MEASURES,
  ceremonyCulturalCardVars,
  ceremonyCulturalVars,
  type CeremonyCardId,
  type CeremonyCell,
  type CeremonyComposition,
} from "@/config/ceremony-compositions";
import { decorLayers } from "@/lib/memorial/decor/decor-layers";
import { CeremonyHeart, CeremonySheet } from "../sheet/CeremonySheet";
import styles from "./CeremonyCultural.module.css";

/**
 * 13-B.05 — the look of a cultural Cérémonie: the shared sheet (cartouches,
 * rules of presence, map link, extensible paper) with a composition's paper,
 * inks and ornaments. Reached only through the collection's renderer
 * (`CeremonyV2`, `CeremonyEpure`), never chosen by itself.
 */

type Collection = CeremonyComposition["collection"];

const COLLECTIONS: readonly Collection[] = ["intemporel", "epure"];
const CARDS: readonly CeremonyCardId[] = ["dateTime", "place", "programme", "practical"];

const byCollection = <T,>(of: (collection: Collection) => T) =>
  Object.fromEntries(COLLECTIONS.map((collection) => [collection, of(collection)])) as Record<Collection, T>;

const GEOMETRY = byCollection((collection) => ({
  ...ceremonyCulturalVars(collection),
  "--m-cells": CEREMONY_CELLS[collection].mobile.length,
  "--d-cells": CEREMONY_CELLS[collection].desktop.length,
}));

const CARD_STYLES = byCollection((collection) =>
  CARDS.reduce(
    (styles, card) => ({ ...styles, [card]: ceremonyCulturalCardVars(collection, card) as CSSProperties }),
    {} as Record<CeremonyCardId, CSSProperties>,
  ),
);

/** Decoration only: the picto of the place never describes the venue. */
function Ornament({ name, collection, className, after }: { name: CeremonyCell; collection: Collection; className: string; after?: string }) {
  const { mobile, desktop } = CEREMONY_CELLS[collection];
  const style = { "--m-cell": Math.max(0, mobile.indexOf(name)), "--d-cell": Math.max(0, desktop.indexOf(name)) } as CSSProperties;
  return <span className={`${styles.ornament} ${className}`} style={style} data-ornament={name} data-after={after} aria-hidden="true" />;
}

export function CeremonyCultural({
  ceremony,
  language,
  headingLevel = "page",
  composition,
}: {
  ceremony: CeremonyContent;
  language: Language;
  headingLevel?: "page" | "section";
  composition: CeremonyComposition;
}) {
  const { collection, ink, sprites } = composition;
  const geometry = {
    ...GEOMETRY[collection],
    ...decorLayers({ "--m-sprite": `url(${sprites.mobile})`, "--d-sprite": `url(${sprites.desktop})` }),
    "--ink-title": ink.title,
    "--ink-text": ink.text,
    "--ink-label": ink.label,
    "--ink-accent": ink.accent,
    "--ink-card": ink.card,
  } as CSSProperties;

  return (
    <CeremonySheet
      ceremony={ceremony}
      language={language}
      headingLevel={headingLevel}
      testId="ceremony-cultural"
      skin={collection}
      skinVariant={composition.variant}
      paper={composition.paper}
      styles={styles}
      geometry={geometry}
      cardClassName={() => styles.card}
      cardStyle={(card) => CARD_STYLES[collection][card]}
      picto={(card) => <Ornament name={card} collection={collection} className={styles.picto} />}
      placeMark={collection === "intemporel" ? <Ornament name="pin" collection={collection} className={styles.pin} /> : null}
      sprig={(after) => <Ornament name="sprig" collection={collection} className={styles.sprig} after={after} />}
      separator={
        collection === "epure" ? (
          <CeremonyHeart className={styles.heart} />
        ) : (
          <Ornament name="symbol" collection={collection} className={styles.symbol} />
        )
      }
      labelTracking={{ nominal: CEREMONY_CULTURAL_MEASURES[collection].mobile.tracking.label, min: 0.04 }}
      data={{ "data-composition": composition.id, "data-collection": collection }}
    />
  );
}
