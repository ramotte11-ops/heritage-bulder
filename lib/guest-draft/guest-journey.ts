import {
  journeySectionForScreen,
  resolveJourney,
  type JourneyOverrides,
  type JourneyScreenId,
  type JourneySection,
  type JourneySnapshot,
} from "@/lib/builder/guided-flow/journey";
import {
  HOME,
  resolveNavigation,
  type NavigationClaim,
  type NavigationState,
} from "@/lib/builder/guided-flow/navigation";
import { resolveStepStates, type StepState } from "@/lib/builder/guided-flow/step-states";
import type { GuestDraftV3 } from "./guest-draft-v3";
import {
  resolveGuestBuilderStage,
  resolveGuestPostHeroScreen,
  type GuestBuilderStage,
} from "./guest-builder-runtime";
import { isGuestHeroCropComplete, isGuestHeroPhotoComplete, isGuestHeroRevealComplete } from "./guest-hero-media";

/**
 * QG 005-B — « Mon parcours » for the guest Builder: the SAME journey the
 * authenticated route computes (`resolveJourney`, one catalog, one set of
 * status rules), read from the local V3 draft.
 *
 * The only local reading is the Hero media: T06-T08 are completed in the
 * local draft (its hero photo reference, crop and ambiance), never through
 * the server media references the route's Hero gates read. The current
 * screen therefore comes from the guest stage, and T06-T08 completion from
 * the local Hero contract; every other screen keeps the catalog's own
 * predicates.
 */

const STAGE_SCREEN: Partial<Record<GuestBuilderStage, JourneyScreenId>> = {
  identity: "identity",
  announcementChoice: "announcementChoice",
  phrase: "phrase",
  heroPhoto: "photo",
  heroCrop: "crop",
  heroReveal: "reveal",
};

/** The journey is offered from T01's answer and the Welcome on, exactly
 * like the route (no « Mon parcours » on the language or Welcome screens). */
export function hasGuestJourney(draft: GuestDraftV3): boolean {
  const stage = resolveGuestBuilderStage(draft);
  return stage !== "language" && stage !== "welcome";
}

/** The catalog screen the draft rests on; `null` once every built screen
 * is behind the family. Meaningful only when `hasGuestJourney`. */
export function guestCurrentJourneyScreen(draft: GuestDraftV3): JourneyScreenId | null {
  const stage = resolveGuestBuilderStage(draft);
  if (stage === "postRevealPending") return resolveGuestPostHeroScreen(draft);
  return STAGE_SCREEN[stage] ?? null;
}

export function guestJourneyOverrides(draft: GuestDraftV3): JourneyOverrides {
  return {
    current: guestCurrentJourneyScreen(draft),
    resolved: {
      photo: isGuestHeroPhotoComplete(draft),
      crop: isGuestHeroCropComplete(draft),
      reveal: isGuestHeroRevealComplete(draft),
    },
  };
}

export function resolveGuestJourney(
  draft: GuestDraftV3,
  revising: JourneyScreenId | null = null,
  reviewingSection: JourneySection | null = revising === null ? null : journeySectionForScreen(revising),
): JourneySnapshot {
  return resolveJourney(draft.content, revising, reviewingSection, guestJourneyOverrides(draft));
}

/** UX-A — the shared navigation engine, read from the local draft. No
 * server locks exist for a guest draft (never published). */
export function resolveGuestNavigation(draft: GuestDraftV3, claim: NavigationClaim): NavigationState {
  if (!hasGuestJourney(draft)) return { claim: HOME, revising: null, reviewingSection: null, previous: null, next: null };
  return resolveNavigation({ content: draft.content, overrides: guestJourneyOverrides(draft) }, claim);
}

/** UX-B — what each screen holds; the photographs live beside `content`. */
export function resolveGuestStepStates(draft: GuestDraftV3): Record<JourneyScreenId, StepState> {
  return resolveStepStates(draft.content, {
    overrides: guestJourneyOverrides(draft),
    holds: { gallery: draft.photos.some((photo) => photo.placement.purpose === "gallery") },
  });
}
