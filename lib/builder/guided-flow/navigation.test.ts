import { describe, expect, it } from "vitest";
import type { MemorialContent } from "@/types/memorial";
import { commitA03 } from "./death-notice-step";
import { builderProgress } from "./human-steps";
import { resolveHeroFlowState } from "./hero-step";
import { readGuidedFlowState } from "./flow-state";
import { JOURNEY_SCREEN_IDS, resolveJourneyScreens, type JourneyLocks, type JourneyScreenId } from "./journey";
import { lockedJourneyScreens } from "./journey-locks";
import {
  HOME,
  afterSave,
  leave,
  openAnswer,
  openReview,
  openSection,
  parseNavigation,
  resolveNavigation,
  serializeNavigation,
  type NavigationClaim,
} from "./navigation";
import { resolveStepStates } from "./step-states";
import { readHero } from "@/lib/memorial/hero";

/** UX-A — one engine for the guest and the authenticated Builder. */

const done = { status: "completed" };
const skipped = { status: "skipped" };
const CROP = { focalX: 0.5, focalY: 0.5, zoom: 1 };
const EPURE = { focalX: 0.2, focalY: 0.3, zoom: 1.2 };

function finished(patch: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): MemorialContent {
  const guidedFlow: Record<string, unknown> = {
    T03: done, T04: skipped, A00: { ...done, answer: "yes" }, T05: done, T06: done, T07: done, T08: done,
    A01: done, A02: skipped,
    A04: { ...done, answer: "yes" }, A05: skipped, A06: skipped, A07: skipped, A08: skipped, A14: skipped,
    A09: skipped, A10: skipped, A11: skipped, A12: skipped, A13: skipped, A15: skipped, A16: skipped, A17: skipped,
  };
  const base = {
    hero: {
      displayName: "Jeanne", birth: null, death: null, shortPhrase: "Toujours là",
      photo: { mediaId: "0b7c4f0e-8d1a-4c33-9a57-7f2c1e9d0a01", crop: CROP, cropsBySkin: { epure: EPURE } },
    },
    deathNotice: {
      announcementText: "Elle nous a quittés.",
      precisions: { generalLocation: null, familyMessage: null, thought: null, quote: null, other: null },
    },
    guidedFlow,
    ...extra,
  } as unknown as MemorialContent;
  const checked = commitA03(base);
  if (!checked.ok) throw new Error(checked.reason);
  const flow: Record<string, unknown> = { ...readGuidedFlowState(checked.content), ...patch };
  for (const key of Object.keys(flow)) if (flow[key] === undefined) delete flow[key];
  return { ...checked.content, guidedFlow: flow } as MemorialContent;
}

const accessible = (content: MemorialContent, locks: JourneyLocks = []) =>
  resolveJourneyScreens(content, undefined, locks).filter((s) => s.accessible).map((s) => s.id);

function walk(content: MemorialContent, start: NavigationClaim, locks: JourneyLocks = []): JourneyScreenId[] {
  const seen: JourneyScreenId[] = [];
  let at = resolveNavigation({ content, locks }, start);
  while (at.revising !== null && seen.length < 40) {
    seen.push(at.revising);
    at = resolveNavigation({ content, locks }, afterSave(at.claim));
  }
  return seen;
}

/** Everything from the ceremony on is still to do. */
const MIDWAY = finished(Object.fromEntries(
  ["A04", "A05", "A06", "A07", "A08", "A14", "A09", "A10", "A11", "A12", "A13", "A15", "A16", "A17"].map((id) => [id, undefined]),
));

describe("continue", () => {
  it("creation, interruption and resume: the first screen left to complete, or the resting one", () => {
    expect(resolveNavigation({ content: MIDWAY }, HOME)).toMatchObject({ revising: null, next: null });
    expect(resolveJourneyScreens(MIDWAY).find((s) => s.status === "current")?.id).toBe("ceremonyMoment");
    expect(resolveNavigation({ content: finished() }, HOME)).toMatchObject({ revising: null, next: null });
  });

  it("goes back screen by screen to the first one, and forward again to where the family stopped", () => {
    const back: JourneyScreenId[] = [];
    let at = resolveNavigation({ content: MIDWAY }, HOME);
    while (at.previous !== null) {
      at = resolveNavigation({ content: MIDWAY }, at.previous);
      back.push(at.revising!);
    }
    expect(back).toEqual(accessible(MIDWAY).filter((id) => id !== "ceremonyMoment").reverse());
    while (at.next !== null) at = resolveNavigation({ content: MIDWAY }, at.next);
    expect(at.claim).toEqual(HOME);
  });

  it("an earlier screen saved leads back to where the family stopped", () => {
    const at = resolveNavigation({ content: MIDWAY }, resolveNavigation({ content: MIDWAY }, HOME).previous!);
    expect(at.revising).toBe("announcementPreview");
    expect(afterSave(at.claim)).toEqual(HOME);
  });
});

describe("a whole rubrique", () => {
  it("shows each applicable screen once, in order, then the rubrique's list", () => {
    const content = finished();
    const seen = walk(content, openSection("ceremony"));
    expect(seen).toEqual(resolveJourneyScreens(content).filter((s) => s.section === "ceremony" && s.accessible).map((s) => s.id));
    expect(seen.length).toBeGreaterThan(5);
    const last = resolveNavigation({ content }, { ...openSection("ceremony"), after: seen.at(-1)! });
    expect(last).toMatchObject({ revising: null, reviewingSection: "ceremony" });
  });

  it("follows the answers changed on the way: « Non » ends the rubrique, « Oui » opens it", () => {
    const after = { ...openSection("ceremony"), after: "ceremonyMoment" as const };
    expect(resolveNavigation({ content: finished({ A04: { ...done, answer: "no" } }) }, after).revising).toBeNull();
    expect(resolveNavigation({ content: finished({ A05: undefined }) }, after).revising).toBe("ceremonyDateTime");
  });
});

describe("one precise answer", () => {
  it("leads back to its rubrique, to the Preview, or to the very screen it was opened from", () => {
    const content = finished();
    const plain = resolveNavigation({ content }, openAnswer(HOME, "ceremonyVenue"));
    expect(plain).toMatchObject({ revising: "ceremonyVenue", previous: null, next: null });
    expect(afterSave(plain.claim)).toEqual({ ...HOME, section: "ceremony" });

    const fromPreview = openAnswer(HOME, "reveal", { preview: true });
    expect(afterSave(fromPreview)).toEqual({ ...HOME, preview: true });
    expect(leave(fromPreview)).toEqual({ ...HOME, preview: true });

    // The Preview opened over a revised screen: both are found again.
    const revised = resolveNavigation({ content }, openAnswer(HOME, "gallery")).claim;
    const ambiance = openAnswer(revised, "reveal", { preview: true });
    expect(resolveNavigation({ content }, afterSave(ambiance))).toMatchObject({ revising: "gallery", claim: { preview: true } });
  });

  it("falls back on its origin when the screen no longer applies", () => {
    const content = finished({ A04: { ...done, answer: "no" } });
    const claim = openAnswer(openAnswer(HOME, "gallery"), "ceremonyVenue", { returnHere: true });
    expect(resolveNavigation({ content }, claim).revising).toBe("gallery");
  });
});

describe("full review", () => {
  it("shows every reached screen once, then the origin", () => {
    const content = finished();
    expect(walk(content, openReview(HOME))).toEqual(accessible(content));
    const claim = openReview(openAnswer(HOME, "phrase"));
    expect(resolveNavigation({ content }, { ...claim, after: "music" }).revising).toBe("phrase");
    expect(leave(claim).screen).toBe("phrase");
  });
});

describe("whatever the claim, only what may be shown", () => {
  const PUBLISHED = lockedJourneyScreens({ status: "published", ceremonyAnnounced: true });
  const OLD = finished({ A00: undefined, A15: undefined, A16: undefined, A17: undefined });

  it.each([
    ["finished", finished(), []],
    ["midway", MIDWAY, []],
    ["old draft without A00, A15, A16, A17", OLD, []],
    ["empty", {} as MemorialContent, []],
    ["published", finished(), PUBLISHED],
    ["published, no ceremony", finished({ A04: { ...done, answer: "no" } }), lockedJourneyScreens({ status: "published" })],
  ] as [string, MemorialContent, JourneyLocks][])("%s", (_label, content, locks) => {
    const frozen = structuredClone(content);
    const allowed = accessible(content, locks);
    for (const intent of ["continue", "section", "answer", "review"] as const) {
      for (const screen of [null, ...JOURNEY_SCREEN_IDS]) {
        for (const section of [null, "person", "ceremony", "deathNotice"] as const) {
          const at = resolveNavigation({ content, locks }, { ...HOME, intent, screen, section });
          for (const claim of [at.claim, at.previous, at.next]) {
            if (claim === null) continue;
            const shown = resolveNavigation({ content, locks }, claim).revising;
            if (shown !== null) expect(allowed).toContain(shown);
          }
          // A reload: the same words give the same place.
          const query = Object.fromEntries(new URLSearchParams(serializeNavigation(at.claim)));
          expect(resolveNavigation({ content, locks }, parseNavigation(query)).revising).toBe(at.revising);
        }
      }
    }
    expect(content).toEqual(frozen);
  });

  it("the published rubriques are walked without their locked screens", () => {
    expect(PUBLISHED).toContain("identity");
    for (const id of walk(finished(), openReview(HOME), PUBLISHED)) expect(PUBLISHED).not.toContain(id);
  });
});

describe("text form", () => {
  it("round-trips, origin included, and keeps the historical links", () => {
    const claims = [
      HOME,
      openSection("gallery"),
      openAnswer(openAnswer(HOME, "gallery"), "reveal", { preview: true }),
      openReview(openAnswer(HOME, "phrase")),
      { ...HOME, intent: "continue" as const, screen: "photo" as const },
      { ...openAnswer(HOME, "gallery"), preview: true },
    ];
    for (const claim of claims) {
      expect(parseNavigation(Object.fromEntries(new URLSearchParams(serializeNavigation(claim))))).toEqual(claim);
    }
    expect(parseNavigation({ etape: "identity", rubrique: "person" })).toMatchObject({ intent: "answer", screen: "identity" });
    expect(parseNavigation({ parcours: "revue", apres: "phrase" })).toMatchObject({ intent: "review", after: "phrase" });
    expect(parseNavigation({ apercu: "1" })).toEqual({ ...HOME, preview: true });
  });

  it("refuses anything outside the catalogs", () => {
    expect(parseNavigation({ etape: "nope" })).toEqual(HOME);
    expect(parseNavigation({ etape: ["identity", "photo"] })).toEqual(HOME);
    expect(parseNavigation({ parcours: "rubrique", rubrique: "nope" })).toEqual(HOME);
    for (const origine of ["x", "answer.nope..", "answer.photo.person.2", "a~b~c~d", "answer.photo.person..x"]) {
      expect(parseNavigation({ etape: "phrase", origine }).origin).toBeNull();
    }
    // Bounded, however many answers are opened from one another.
    let claim = openAnswer(HOME, "phrase");
    for (let i = 0; i < 10; i += 1) claim = openAnswer(claim, "photo", { returnHere: true });
    expect(parseNavigation(Object.fromEntries(new URLSearchParams(serializeNavigation(claim))))).toEqual(claim);
  });
});

describe("step states", () => {
  it("tells filled, skipped, to complete and not applicable apart — from what is stored", () => {
    const states = resolveStepStates(finished({ A16: undefined, A04: { ...done, answer: "yes" } }, {
      ceremony: { date: null, time: null, venueName: "Église", address: null, access: null, note: null },
    }));
    expect(states).toMatchObject({
      identity: "filled", phrase: "filled", announcementDetails: "skipped",
      // Typed, then passed: it is stored.
      ceremonyVenue: "filled", ceremonyAddress: "skipped", gallery: "skipped", video: "toComplete",
    });
    const none = resolveStepStates(finished({ A00: { ...done, answer: "no" }, A04: { ...done, answer: "no" } }));
    expect(none).toMatchObject({ announcementText: "notApplicable", ceremonyVenue: "notApplicable", ceremonyMoment: "filled" });
    expect(resolveStepStates(finished(), { holds: { gallery: true } }).gallery).toBe("filled");
  });

  it("a locked step never answered can no longer be completed", () => {
    const locks = lockedJourneyScreens({ status: "published" });
    expect(resolveStepStates(MIDWAY, { locks }).ceremonyMoment).toBe("notApplicable");
  });
});

describe("progress — applicable steps only", () => {
  const progress = (content: MemorialContent) => builderProgress(resolveHeroFlowState(content, readHero(content)));

  it("a finished tribute reads 100 %, whatever the family is concerned with", () => {
    expect(progress(finished())).toBe(1);
    expect(progress(finished({ A00: { ...done, answer: "no" }, A04: { ...done, answer: "no" } }))).toBe(1);
  });

  it("never moves back when a question opens others", () => {
    for (const answer of ["yes", "no"]) {
      expect(progress(finished({ ...readGuidedFlowState(MIDWAY), A05: undefined, A06: undefined, A07: undefined, A08: undefined, A14: undefined, A04: { ...done, answer } })))
        .toBeGreaterThan(progress(MIDWAY));
    }
  });
});
