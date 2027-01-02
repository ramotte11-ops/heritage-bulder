import { describe, expect, it } from "vitest";
import type { MemorialContent } from "@/types/memorial";
import {
  resolveJourney,
  resolveJourneyScreens,
  type JourneyScreenId,
  type JourneySection,
} from "@/lib/builder/guided-flow/journey";
import { HOME, afterSave, openAnswer, openReview } from "@/lib/builder/guided-flow/navigation";
import { traditionsConfirmationAnswer } from "@/lib/builder/guided-flow/traditions-step";
import { createGuestDraftV3, updateGuestDraftV3, type GuestDraftV3 } from "./guest-draft-v3";
import {
  guestCurrentJourneyScreen,
  guestJourneyOverrides,
  hasGuestJourney,
  resolveGuestJourney,
  resolveGuestNavigation,
} from "./guest-journey";

const revisionTarget = (d: GuestDraftV3, id: JourneyScreenId | null) =>
  id === null ? null : resolveGuestNavigation(d, openAnswer(HOME, id)).revising;
const reviewingSection = (d: GuestDraftV3, section: JourneySection | null) =>
  resolveGuestNavigation(d, { ...HOME, section }).reviewingSection;

/**
 * QG 005-B — « Mon parcours » read from the local V3 draft: the route's
 * one journey, with only T06-T08 taken from the local Hero contract.
 */

const NOW = "2026-10-30T10:00:00.000Z";

function draft(content: Record<string, unknown>, {
  language = "fr" as const,
  heroCrop = { focalX: 0.5, focalY: 0.5, zoom: 1 } as { focalX: number; focalY: number; zoom: number } | null,
  withHeroPhoto = true,
  skinVariant = "light" as "light" | "dark" | null,
} = {}): GuestDraftV3 {
  const created = createGuestDraftV3({
    draftId: "guest-journey",
    transferKey: "guest-journey-transfer",
    now: NOW,
    language,
    content: content as MemorialContent,
  });
  if (!created.ok) throw new Error(created.reason);
  const updated = updateGuestDraftV3(created.draft, {
    now: NOW,
    skinVariant,
    photos: withHeroPhoto ? [{ localId: "local-hero", placement: { purpose: "hero", crop: heroCrop } }] : [],
  });
  if (!updated.ok) throw new Error(updated.reason);
  return updated.draft;
}

const HERO = { displayName: "Jeanne", birth: null, death: null, shortPhrase: "Toujours là", photo: null };
const THROUGH_T08 = {
  hero: HERO,
  guidedFlow: {
    T04: { status: "skipped" },
    A00: { status: "completed", answer: "no" },
    T05: { status: "completed" },
    T06: { status: "completed" },
    T07: { status: "completed" },
    T08: { status: "completed" },
  },
};

function statuses(d: GuestDraftV3) {
  return Object.fromEntries(resolveJourneyScreens(d.content, guestJourneyOverrides(d)).map((s) => [s.id, s.status]));
}

describe("guest journey — Hero read from the local draft", () => {
  it("is offered from the first Hero question on, never on T01 or the Welcome", () => {
    expect(hasGuestJourney(draft({}, { language: null as never, withHeroPhoto: false, skinVariant: null }))).toBe(false);
    expect(hasGuestJourney(draft({}, { withHeroPhoto: false, skinVariant: null }))).toBe(false);
    expect(hasGuestJourney(draft({ welcome: { status: "completed" } }, { withHeroPhoto: false, skinVariant: null })))
      .toBe(true);
  });

  it("after a local T08: the whole Hero is done and the route's next screen is current", () => {
    const d = draft(THROUGH_T08);
    // The route's own reading, with no server photo, would stop at the Hero.
    expect(resolveJourney(d.content).current).not.toBe("ceremonyMoment");
    expect(guestCurrentJourneyScreen(d)).toBe("ceremonyMoment");
    expect(statuses(d)).toMatchObject({
      identity: "done",
      announcementChoice: "done",
      phrase: "done",
      photo: "done",
      crop: "done",
      reveal: "done",
      ceremonyMoment: "current",
    });
    expect(resolveGuestJourney(d).sections.find((s) => s.id === "person")?.status).toBe("done");
  });

  it("a replaced photo (crop reset) makes the crop current again, the ambiance still reached", () => {
    const d = draft(THROUGH_T08, { heroCrop: null });
    expect(guestCurrentJourneyScreen(d)).toBe("crop");
    expect(statuses(d)).toMatchObject({ photo: "done", crop: "current", reveal: "upcoming" });
  });

  it("a reopened photo (T06 unmarked) is current; its still-valid crop stays done, as on the route", () => {
    const flow: Record<string, unknown> = { ...THROUGH_T08.guidedFlow };
    delete flow.T06;
    const d = draft({ ...THROUGH_T08, guidedFlow: flow });
    expect(guestCurrentJourneyScreen(d)).toBe("photo");
    expect(statuses(d)).toMatchObject({ photo: "current", crop: "done" });
    expect(revisionTarget(d, "identity")).toBe("identity");
    expect(revisionTarget(d, "photo")).toBeNull();
  });

  it("before T08: the ambiance is current and the crop reopenable", () => {
    const flow: Record<string, unknown> = { ...THROUGH_T08.guidedFlow };
    delete flow.T08;
    const d = draft({ ...THROUGH_T08, guidedFlow: flow }, { skinVariant: null });
    expect(guestCurrentJourneyScreen(d)).toBe("reveal");
    expect(revisionTarget(d, "crop")).toBe("crop");
  });
});

describe("guest revision rules — the route's own", () => {
  const d = draft(THROUGH_T08);

  it("accepts a reached screen, refuses the current one, an upcoming one, a hidden one and null", () => {
    expect(revisionTarget(d, "phrase")).toBe("phrase");
    expect(revisionTarget(d, "reveal")).toBe("reveal");
    expect(revisionTarget(d, "ceremonyMoment")).toBeNull();
    expect(revisionTarget(d, "gallery")).toBeNull();
    expect(revisionTarget(d, "announcementText")).toBeNull();
    expect(revisionTarget(d, null)).toBeNull();
  });

  it("keeps a reviewed rubrique only while it holds an accessible screen", () => {
    expect(reviewingSection(d, "person")).toBe("person");
    expect(reviewingSection(d, "gallery")).toBeNull();
    expect(reviewingSection(d, null)).toBeNull();
  });

  it("carries the revision and the rubrique into the snapshot, and never writes", () => {
    const before = structuredClone(d);
    const snapshot = resolveGuestJourney(d, "identity");
    expect(snapshot).toMatchObject({ current: "ceremonyMoment", revising: "identity", reviewingSection: "person" });
    expect(d).toEqual(before);
  });
});

describe("Chef 03 / O03 — guest: Traditions independent of A00, « À compléter » when unconfirmed", () => {
  const ENTRY = { id: "t-guest", origin: "custom", suggestionId: null, title: null, text: "Un repère fictif." };
  const PAST_A09 = (a09: Record<string, unknown>) => ({
    hero: HERO,
    traditions: { entries: [ENTRY] },
    guidedFlow: {
      ...THROUGH_T08.guidedFlow,
      A04: { status: "completed", answer: "no" },
      A09: a09,
    },
  });
  const traditions = (d: GuestDraftV3) => resolveGuestJourney(d).sections.flatMap((s) => s.screens).find((s) => s.id === "traditions")!;

  it("A00 = no, after the ceremony: Traditions is the current screen", () => {
    const d = draft({ ...THROUGH_T08, guidedFlow: { ...THROUGH_T08.guidedFlow, A04: { status: "completed", answer: "no" } } });
    expect(guestCurrentJourneyScreen(d)).toBe("traditions");
  });

  it("unconfirmed repères: « À compléter », reopenable; confirmed: « Terminée »", () => {
    const pending = draft(PAST_A09({ status: "skipped" }));
    expect(traditions(pending)).toMatchObject({ status: "toComplete", accessible: true, pendingConfirmation: true });
    expect(revisionTarget(pending, "traditions")).toBe("traditions");
    const answer = traditionsConfirmationAnswer({ traditions: { entries: [ENTRY] } } as unknown as MemorialContent);
    const confirmed = draft(PAST_A09({ status: "completed", answer }));
    expect(traditions(confirmed)).toMatchObject({ status: "done", pendingConfirmation: false });
    // The route's next screen is the same either way: no forced return.
    expect(guestCurrentJourneyScreen(pending)).toBe(guestCurrentJourneyScreen(confirmed));
  });
});

describe("Chef 03 / O05 — guest full review, by the route's own rule", () => {
  const DONE = {
    hero: HERO,
    guidedFlow: {
      ...THROUGH_T08.guidedFlow,
      A04: { status: "completed", answer: "no" },
      A09: { status: "skipped" },
      A10: { status: "skipped" },
      A11: { status: "skipped" },
      A12: { status: "skipped" },
      A13: { status: "skipped" },
      A15: { status: "skipped" },
      A16: { status: "skipped" },
      A17: { status: "skipped" },
    },
  };

  it("walks every reopenable screen once, in order, from identity, then ends", () => {
    const d = draft(DONE);
    expect(guestCurrentJourneyScreen(d)).toBeNull();
    const steps: string[] = [];
    let at = resolveGuestNavigation(d, openReview(HOME));
    while (at.revising !== null) {
      steps.push(at.revising);
      at = resolveGuestNavigation(d, afterSave(at.claim));
    }
    expect(steps[0]).toBe("identity");
    expect(steps).toEqual(resolveJourneyScreens(d.content, guestJourneyOverrides(d)).filter((s) => s.accessible).map((s) => s.id));
    // The local Hero (T06-T08) is part of it: photos stay local, nothing re-uploaded.
    expect(steps).toEqual(expect.arrayContaining(["photo", "crop", "reveal", "traditions"]));
    expect(steps).not.toContain("announcementText");
  });

  it("a review step stays shown only while reopenable — the current screen included", () => {
    const mid = draft({ ...THROUGH_T08, guidedFlow: { ...THROUGH_T08.guidedFlow } });
    const current = guestCurrentJourneyScreen(mid);
    const at = (screen: JourneyScreenId | null) =>
      resolveGuestNavigation(mid, { ...HOME, intent: "review", screen }).revising;
    expect(at(current)).toBe(current);
    expect(at("gallery")).toBeNull();
    expect(at(null)).toBe("identity");
  });
});

