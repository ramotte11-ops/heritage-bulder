import type { ArtisticStoredValues } from "@/lib/memorial/artistic-trial";
import type { HeroContent, HeroCrop } from "@/types/hero";

/**
 * UX-H — what a trial needs from its host, and what it hands back. The
 * authenticated route answers with Server Actions
 * (app/builder/[memorialId]/artistic-trial-actions.ts), the guest Builder with
 * its local draft (lib/guest-draft/guest-hero-media.ts). One screen, one
 * contract: nothing below knows which of the two is behind it.
 */

/** The photo's two framings; `null`: never set, the collection's default. */
export interface HeroCrops {
  intemporel: HeroCrop | null;
  epure: HeroCrop | null;
}

/** The tribute as stored now. Reading it writes nothing. */
export interface ArtisticTrialData {
  stored: Required<ArtisticStoredValues>;
  /** Of the draft, read with the rest: it tells whether a write went through. */
  revision: number;
  hero: HeroContent;
  photoUrl: string;
  crops: HeroCrops;
}

export interface ArtisticConfirmRequest {
  expected: Required<ArtisticStoredValues>;
  choice: Required<ArtisticStoredValues>;
  /** Only the framings adjusted during the trial. */
  crops: Partial<HeroCrops>;
  /** Chosen from the first reveal: the choice also completes that step. */
  completesReveal: boolean;
}

/**
 * `identity`: the style changed elsewhere; the trial reloads what is stored.
 * `draft`: the content did; the screen underneath is out of date too.
 */
export type ArtisticConfirmResult =
  | { status: "saved"; updatedAt: string; revision: number }
  | { status: "conflict"; on: "identity" | "draft" };
