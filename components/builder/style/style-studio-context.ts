"use client";

import { createContext, useContext } from "react";
import type { ArtisticIdentityId } from "@/config/artistic-catalogue";
import type { SkinVariant } from "@/config/skins";
import type { ArtisticStoredValues } from "@/lib/memorial/artistic-trial";
import type { ArtisticConfirmRequest, ArtisticConfirmResult, ArtisticTrialData } from "@/lib/memorial/artistic-trial-port";

/** UX-H — what a host gives the style studio (StyleStudio.tsx). */
export interface StyleStudioPort {
  /** This tribute's own key on this device (the invitation is proposed once). */
  tributeKey: string;
  /** Decided by the server (`offeredArtisticIdentities`), never here. */
  offered: readonly ArtisticIdentityId[];
  stored: ArtisticStoredValues;
  /** « Mon style »: from the first confirmed reveal on. */
  menu: boolean;
  /** `release`: what the reading holds on this device, once it is closed. */
  load(): Promise<(ArtisticTrialData & { release?: () => void }) | null>;
  confirm(request: ArtisticConfirmRequest, expectedRevision: number): Promise<ArtisticConfirmResult>;
  /** Kept on this device: a refusal is always an answer, never a lost one. */
  onDevice?: boolean;
}

/** The gallery opened from the reveal: it starts on what that screen shows. */
export interface GalleryOpening {
  shown: ArtisticIdentityId;
  skinVariant: SkinVariant;
  /** The choice completes the reveal: called once it is saved. */
  onChosen: () => void;
}

export interface StyleStudioHandle {
  tributeKey: string;
  /** Several universes are open to this family. */
  offersUniverses: boolean;
  /** `null`: nothing to choose on this screen. */
  openMenu: (() => void) | null;
  openGallery(opening: GalleryOpening): void;
}

/** `null` outside a host, or for a tribute without any choice of style. */
export const StyleStudioContext = createContext<StyleStudioHandle | null>(null);

export function useStyleStudio(): StyleStudioHandle | null {
  return useContext(StyleStudioContext);
}
