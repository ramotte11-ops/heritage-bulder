"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { PublicVideoPlaybackMap } from "@/lib/memorial/video/video-section";

/**
 * 10-B3-D — « Voir plus de vidéos » sur la page publique.
 *
 * La page fournit le chargeur : une Server Action liée à SON slug, qui
 * revérifie droits, version publiée et échéance à chaque demande. Le
 * navigateur ne choisit ni l'hommage ni ce qui est lisible : il ne transmet
 * que les identifiants des vidéos annoncées. Sans fournisseur, aucune vidéo
 * supplémentaire n'est proposée.
 */
export type PublicVideoMoreLoader = (ids: string[]) => Promise<PublicVideoPlaybackMap>;

const PublicVideoMoreContext = createContext<PublicVideoMoreLoader | null>(null);

export function PublicVideoMoreProvider({ load, children }: { load: PublicVideoMoreLoader; children: ReactNode }) {
  return <PublicVideoMoreContext.Provider value={load}>{children}</PublicVideoMoreContext.Provider>;
}

export function usePublicVideoMore(): PublicVideoMoreLoader | null {
  return useContext(PublicVideoMoreContext);
}
