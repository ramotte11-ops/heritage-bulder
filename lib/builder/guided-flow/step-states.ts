import type { MemorialContent } from "@/types/memorial";
import { hasOpenContributionFeature, inspectContributionsSettings } from "@/lib/memorial/contributions/contributions-settings";
import { readCeremony } from "@/lib/memorial/ceremony";
import { readDeathNotice } from "@/lib/memorial/death-notice";
import { inspectGallery } from "@/lib/memorial/gallery-content";
import { readHero } from "@/lib/memorial/hero";
import { inspectLegacy } from "@/lib/memorial/legacy";
import { inspectLovedThings } from "@/lib/memorial/loved-things";
import { readSongReference } from "@/lib/memorial/music/song-content";
import { inspectPersonWords } from "@/lib/memorial/person-words";
import { inspectTraditions } from "@/lib/memorial/traditions";
import { inspectVideoContent } from "@/lib/memorial/video/video-content";
import { readAnnouncementChoice } from "./announcement-choice-step";
import {
  JOURNEY_SCREENS,
  resolveJourneyScreens,
  type JourneyLocks,
  type JourneyOverrides,
  type JourneyScreenId,
} from "./journey";

/**
 * UX-A — what each step really holds, the statuses the summary shows (UX-B):
 *
 * - `filled`: treated, and something is stored;
 * - `skipped`: treated, and nothing is stored;
 * - `toComplete`: applies (or may still apply) and is not treated yet;
 * - `notApplicable`: not asked, given the family's answers — or no longer
 *   possible, for a step never answered and locked since publication.
 *
 * Read from the CONTENT, not from the record's word alone: a venue typed
 * then passed is stored and may be published, so it is `filled`; a venue
 * validated then emptied is `skipped`.
 */
export type StepState = "filled" | "skipped" | "toComplete" | "notApplicable";

const has = (value: unknown) => typeof value === "string" && value.trim() !== "";

/** Only the steps that can be passed or left empty; every other one cannot
 * be treated without its matter. An unreadable matter counts as stored:
 * something is there. */
const HOLDS: Partial<Record<JourneyScreenId, (content: MemorialContent) => boolean>> = {
  announcementChoice: (c) => readAnnouncementChoice(c) !== "later",
  phrase: (c) => has(readHero(c).shortPhrase),
  announcementDetails: (c) => Object.values(readDeathNotice(c).precisions).some(has),
  ceremonyDateTime: (c) => has(readCeremony(c).date) || has(readCeremony(c).time),
  ceremonyVenue: (c) => has(readCeremony(c).venueName),
  ceremonyAddress: (c) => has(readCeremony(c).address) || has(readCeremony(c).access),
  ceremonyProgramme: (c) => (readCeremony(c).programme ?? []).length > 0,
  ceremonyNote: (c) => has(readCeremony(c).note),
  traditions: (c) => {
    const read = inspectTraditions(c);
    return read.status === "corrupted" || read.traditions.entries.length > 0;
  },
  personSheet: (c) => {
    const words = inspectPersonWords(c);
    const loved = inspectLovedThings(c);
    const legacy = inspectLegacy(c);
    if (words.status === "corrupted" || loved.status === "corrupted" || legacy.status === "corrupted") return true;
    return has(words.personWords.text) || has(loved.lovedThings.text) || has(legacy.legacy.text);
  },
  gallery: (c) => {
    const read = inspectGallery(c);
    return read.status === "corrupted" || read.gallery.items.length > 0;
  },
  contributions: (c) => {
    const read = inspectContributionsSettings(c);
    return read.status === "corrupted" || hasOpenContributionFeature(read.features);
  },
  video: (c) => {
    const read = inspectVideoContent(c);
    return read.status === "corrupted" || read.items.length > 0;
  },
  music: (c) => readSongReference(c) !== null,
};

export function resolveStepStates(
  content: MemorialContent,
  options: {
    overrides?: JourneyOverrides;
    locks?: JourneyLocks;
    /** Matter a local host keeps outside `content` (the guest's photographs). */
    holds?: Partial<Record<JourneyScreenId, boolean>>;
  } = {},
): Record<JourneyScreenId, StepState> {
  const { overrides, locks, holds } = options;
  const screens = resolveJourneyScreens(content, overrides, locks);
  return Object.fromEntries(
    screens.map(({ id, status, pendingConfirmation }, index): [JourneyScreenId, StepState] => {
      if (status === "hidden" || status === "deferred") return [id, "notApplicable"];
      const treated = overrides?.resolved?.[id] ?? JOURNEY_SCREENS[index].resolved(content);
      if (!treated && locks?.includes(id)) return [id, "notApplicable"];
      if (!treated || status === "current" || status === "upcoming" || pendingConfirmation) return [id, "toComplete"];
      return [id, (holds?.[id] ?? HOLDS[id]?.(content) ?? true) ? "filled" : "skipped"];
    }),
  ) as Record<JourneyScreenId, StepState>;
}

/**
 * UX-B — one status for a whole rubrique. `notApplicable` screens do not
 * count; a rubrique passed in full reads `skipped`, one real answer makes
 * it `filled`, and anything left to do reads `toComplete`.
 */
export function sectionStepState(states: readonly StepState[]): StepState {
  const applicable = states.filter((state) => state !== "notApplicable");
  if (applicable.length === 0) return "notApplicable";
  if (applicable.includes("toComplete")) return "toComplete";
  return applicable.includes("filled") ? "filled" : "skipped";
}
