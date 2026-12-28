"use client";

import { createContext, useContext } from "react";
import { createPlacements, type Placements } from "@/lib/memorial/contributions/placement/placement-client";

/** 13-B.14 — le moteur de placement de la page : un seul, créé à la première demande. */
let page: Placements | null = null;
const PlacementsContext = createContext<Placements | null>(null);
/** Tests : un moteur donné à la place de celui de la page. */
export const PlacementsProvider = PlacementsContext.Provider;

export function usePlacements(): Placements {
  const given = useContext(PlacementsContext);
  return given ?? (page ??= createPlacements());
}
