"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { GalleryComposition } from "@/config/gallery-compositions";

/**
 * 13-L5 — la COLLECTION d'une Galerie A13 (Intemporel ou Épure), distincte de
 * son ambiance (`theme` light / dark), qui reste celle du moteur.
 *
 * Épure n'est qu'une matière : sous ce contexte, les composants de RENDU
 * (scènes, tirages, Albums, Visionneuse) prennent les fonds, papiers et
 * encres de `config/gallery-epure-v1.ts`. Le solveur, les manifestes, la
 * mise en page et l'autorité des glyphes du titre ne lisent jamais ce
 * contexte : la géométrie Épure est la géométrie Light, à l'identique.
 * Hors contexte : Intemporel, inchangé.
 */
export type A13Collection = "intemporel" | "epure";

const A13CollectionContext = createContext<A13Collection>("intemporel");

export function A13CollectionProvider({ collection, children }: { collection: A13Collection; children: ReactNode }) {
  return <A13CollectionContext.Provider value={collection}>{children}</A13CollectionContext.Provider>;
}

export function useA13Collection(): A13Collection {
  return useContext(A13CollectionContext);
}

/** Attribut de la scène, clé des règles CSS de matière Épure. */
export function a13CollectionAttr(collection: A13Collection): { "data-a13-collection"?: "epure" } {
  return collection === "epure" ? { "data-a13-collection": "epure" } : {};
}

/** 13-B.08 — the cultural dress of the same Gallery, or null (universal). */
const GalleryCompositionContext = createContext<GalleryComposition | null>(null);

export function GalleryCompositionProvider({ composition, children }: { composition: GalleryComposition | null; children: ReactNode }) {
  return <GalleryCompositionContext.Provider value={composition}>{children}</GalleryCompositionContext.Provider>;
}

export function useGalleryComposition(): GalleryComposition | null {
  return useContext(GalleryCompositionContext);
}
