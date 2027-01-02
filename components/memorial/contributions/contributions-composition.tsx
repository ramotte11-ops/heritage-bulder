"use client";

import { createContext, useContext, type CSSProperties } from "react";
import type { ContributionsComposition, ContributionsGround } from "@/config/contributions-compositions/types";
import type { ContributionsFormat } from "@/config/contributions-master-measurements";
import { decorLayers } from "@/lib/memorial/decor/decor-layers";

/**
 * 13-B.12 — l'identité culturelle de la rubrique, lue par ce qui ENTOURE les
 * contributions : scènes, état vide, en-tête, actions, Album. Vide : tout
 * reste la rubrique universelle. Les cartes (`ContributionCards`,
 * `contributions-dress`) ne lisent jamais ce contexte.
 */
const CompositionContext = createContext<ContributionsComposition | null>(null);

export const ContributionsCompositionProvider = CompositionContext.Provider;

export function useContributionsComposition(): ContributionsComposition | null {
  return useContext(CompositionContext);
}

/**
 * Corps du titre (px source) : un titre long (« Contribuciones de los seres
 * queridos ») est composé plus petit, pour rester entre les ornements.
 */
export function culturalTitleSize(title: string, frame: ContributionsFormat, size: number): number {
  const long = title.length > 30;
  if (frame === "mobile") return long ? 56 : size;
  return long ? Math.max(56, Math.round((size * 29) / title.length)) : size;
}

/** Haut et bas du décor, papier répété entre les deux : la hauteur de la scène est libre. */
export function culturalGround({ top, middle, bottom, tone }: ContributionsGround): CSSProperties {
  return {
    backgroundColor: tone,
    ...decorLayers({ backgroundImage: `url(${top}), url(${bottom}), url(${middle})` }),
    backgroundSize: "100% auto, 100% auto, 100% auto",
    backgroundPosition: "top center, bottom center, top center",
    backgroundRepeat: "no-repeat, no-repeat, repeat-y",
  };
}

/** Encres de l'univers, aux noms que lisent déjà les feuilles de style de la rubrique. */
export function culturalInk({ ink, ...grounds }: ContributionsComposition, frame: ContributionsFormat): CSSProperties {
  return {
    "--title": ink.title,
    "--text": ink.text,
    "--rule": grounds[frame].rule,
    "--button-fill": ink.buttonFill,
    "--button-border": ink.buttonFill,
    "--button-text": ink.buttonText,
    "--quill": ink.quill,
    "--outline-border": ink.outline,
    "--outline-text": ink.outline,
    // Noms propres à la culture : l'en-tête Épure garde ses jetons quand ils sont absents.
    "--culture-title": ink.title,
    "--culture-text": ink.text,
    "--culture-fill": ink.buttonFill,
    "--culture-fill-hover": `color-mix(in srgb, ${ink.buttonFill} 88%, #fff)`,
    "--culture-on-fill": ink.buttonText,
    "--culture-outline": ink.outline,
  } as CSSProperties;
}
