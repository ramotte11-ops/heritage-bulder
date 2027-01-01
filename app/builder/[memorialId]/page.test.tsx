import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { MemorialContent, MemorialVersion, StoredMemorialConfig } from "@/types/memorial";
import { deathNoticePreviewFingerprint } from "@/lib/builder/guided-flow/death-notice-step";
import { currentJourneyScreen, type JourneyScreenId } from "@/lib/builder/guided-flow/journey";
import {
  HOME,
  afterSave,
  openAnswer,
  openSection,
  serializeNavigation,
  type NavigationClaim,
} from "@/lib/builder/guided-flow/navigation";

/**
 * Mission 021 — the real Builder entry point.
 *
 * These tests exercise app/builder/[memorialId]/page.tsx exactly the way
 * app/owner/page.test.tsx exercises app/owner/page.tsx: call the async
 * Server Component directly and inspect what it returns (or throws), no
 * DOM rendering (this project's Vitest runs in the "node" environment —
 * see vitest.config.mts, and no components/builder/* file has a DOM
 * test either).
 *
 * The real security decision (`authorizeMemorialForRequest`) and the
 * real resume orchestration (`resumeBuilderSession`) already have their
 * own exhaustive unit tests (lib/auth/heritage-session.test.ts,
 * lib/auth/memorial-access.test.ts, lib/builder/resume-session.test.ts)
 * — this file does not re-prove their internals, only that THIS route
 * calls them correctly, in the right order, and never substitutes a
 * fixture or a second authorization path of its own.
 */

const { getHeritageActor, authorizeMemorialForRequest } = vi.hoisted(() => ({
  getHeritageActor: vi.fn(),
  authorizeMemorialForRequest: vi.fn(),
}));
vi.mock("@/lib/auth/heritage-session", () => ({ getHeritageActor, authorizeMemorialForRequest }));

const { resumeBuilderSession } = vi.hoisted(() => ({ resumeBuilderSession: vi.fn() }));
vi.mock("@/lib/builder/resume-session", () => ({ resumeBuilderSession }));

const { createServerSupabaseClient } = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn().mockResolvedValue({ fake: "session-scoped-client" }),
}));
vi.mock("@/lib/supabase/server-client", () => ({ createServerSupabaseClient }));

const { SupabaseMemorialConfigRepository } = vi.hoisted(() => ({
  SupabaseMemorialConfigRepository: vi
    .fn()
    .mockImplementation(function SupabaseMemorialConfigRepository() {
      return { findConfigById: vi.fn() };
    }),
}));
vi.mock("@/lib/adapters/supabase/memorial-config-repository", () => ({
  SupabaseMemorialConfigRepository,
}));

// Mission 021B: `persist` is a BOUND Server Action, so the page must
// import the action itself. The bound function is what BuilderShell
// receives — these tests check the binding, never the action's own
// behaviour (that is actions.test.ts's job).
const { saveDraftAction } = vi.hoisted(() => ({
  saveDraftAction: vi.fn(async () => ({ updatedAt: "2026-02-01T00:00:00.000Z" })),
}));
// Mission 023: `saveLanguageAction` is bound the same way as
// `saveDraftAction` — see the "wires LanguageStep's persist" test below.
const { saveLanguageAction } = vi.hoisted(() => ({
  saveLanguageAction: vi.fn(async () => undefined),
}));
vi.mock("./actions", () => ({ saveDraftAction, saveLanguageAction }));

const { SupabaseDraftRepository, draftRepositoryInstance } = vi.hoisted(() => {
  const instance = { getDraftContent: vi.fn(), saveDraftContent: vi.fn() };
  return {
    draftRepositoryInstance: instance,
    SupabaseDraftRepository: vi.fn().mockImplementation(function SupabaseDraftRepository() {
      return instance;
    }),
  };
});
vi.mock("@/lib/adapters/supabase/draft-repository", () => ({ SupabaseDraftRepository }));

const { notFound, redirect } = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));
vi.mock("next/navigation", () => ({ notFound, redirect }));

const { BuilderShell } = vi.hoisted(() => ({ BuilderShell: vi.fn(() => null) }));
vi.mock("@/components/builder/BuilderShell", () => ({ BuilderShell }));

const { LanguageStep } = vi.hoisted(() => ({ LanguageStep: vi.fn(() => null) }));
vi.mock("@/components/builder/LanguageStep", () => ({ LanguageStep }));

const { WelcomeStep } = vi.hoisted(() => ({ WelcomeStep: vi.fn(() => null) }));
vi.mock("@/components/builder/WelcomeStep", () => ({ WelcomeStep }));

const { AnnouncementChoiceStep } = vi.hoisted(() => ({ AnnouncementChoiceStep: vi.fn(() => null) }));
vi.mock("@/components/builder/AnnouncementChoiceStep", () => ({ AnnouncementChoiceStep }));

// Mission 032 — PAGE A / PAGE B, mocked the same way as LanguageStep
// above: this file only proves the ROUTE wires them
// correctly (gate condition, props, persist binding), never their own
// rendering — that is hero-step.test.ts's and each component's own
// concern. Mocking them also keeps this suite out of next/font
// (components/builder/fonts.ts), which BuilderScreen — and therefore
// these two components — pulls in transitively.
const { HeroIdentityStep } = vi.hoisted(() => ({ HeroIdentityStep: vi.fn(() => null) }));
vi.mock("@/components/builder/HeroIdentityStep", () => ({ HeroIdentityStep }));

const { HeroPhraseStep } = vi.hoisted(() => ({ HeroPhraseStep: vi.fn(() => null) }));
vi.mock("@/components/builder/HeroPhraseStep", () => ({ HeroPhraseStep }));

// Mission 033 — PAGE C, mocked the same way and for the same reasons as
// HeroIdentityStep/HeroPhraseStep above.
const { HeroPhotoStep } = vi.hoisted(() => ({ HeroPhotoStep: vi.fn(() => null) }));
vi.mock("@/components/builder/HeroPhotoStep", () => ({ HeroPhotoStep }));

// Mission 034 — PAGE D, mocked the same way again.
const { HeroCropStep } = vi.hoisted(() => ({ HeroCropStep: vi.fn(() => null) }));
vi.mock("@/components/builder/HeroCropStep", () => ({ HeroCropStep }));

// Mission 035 — PAGE E, mocked the same way again (and for the same
// "keep this suite out of next/font" reason — HeroRevealStep pulls in
// HeroIntemporel, which pulls in the Hero-specific fonts).
const { HeroRevealStep } = vi.hoisted(() => ({ HeroRevealStep: vi.fn(() => null) }));
vi.mock("@/components/builder/HeroRevealStep", () => ({ HeroRevealStep }));

// Mission 039 — A01/A02, mocked the same way and for the same reasons.
const { DeathNoticeAnnouncementStep } = vi.hoisted(() => ({
  DeathNoticeAnnouncementStep: vi.fn(() => null),
}));
vi.mock("@/components/builder/DeathNoticeAnnouncementStep", () => ({ DeathNoticeAnnouncementStep }));

const { DeathNoticePrecisionsStep } = vi.hoisted(() => ({
  DeathNoticePrecisionsStep: vi.fn(() => null),
}));
vi.mock("@/components/builder/DeathNoticePrecisionsStep", () => ({ DeathNoticePrecisionsStep }));

// Mission 039B — A03, mocked the same way and for the same reasons (also
// keeps this suite out of next/font — DeathNoticePreviewStep pulls in
// DeathNoticeIntemporel, which pulls in the Hero-specific fonts).
const { DeathNoticePreviewStep } = vi.hoisted(() => ({
  DeathNoticePreviewStep: vi.fn(() => null),
}));
vi.mock("@/components/builder/DeathNoticePreviewStep", () => ({ DeathNoticePreviewStep }));

// Mission 040 — A04-A08, mocked the same way and for the same reasons as
// the Death Notice screens above.
const { CeremonyMomentStep } = vi.hoisted(() => ({ CeremonyMomentStep: vi.fn(() => null) }));
vi.mock("@/components/builder/CeremonyMomentStep", () => ({ CeremonyMomentStep }));

const { CeremonyDateTimeStep } = vi.hoisted(() => ({ CeremonyDateTimeStep: vi.fn(() => null) }));
vi.mock("@/components/builder/CeremonyDateTimeStep", () => ({ CeremonyDateTimeStep }));

const { CeremonyVenueStep } = vi.hoisted(() => ({ CeremonyVenueStep: vi.fn(() => null) }));
vi.mock("@/components/builder/CeremonyVenueStep", () => ({ CeremonyVenueStep }));

const { CeremonyAddressStep } = vi.hoisted(() => ({ CeremonyAddressStep: vi.fn(() => null) }));
vi.mock("@/components/builder/CeremonyAddressStep", () => ({ CeremonyAddressStep }));

const { CeremonyProgrammeStep } = vi.hoisted(() => ({ CeremonyProgrammeStep: vi.fn(() => null) }));
vi.mock("@/components/builder/CeremonyProgrammeStep", () => ({ CeremonyProgrammeStep }));

const { CeremonyNoteStep } = vi.hoisted(() => ({ CeremonyNoteStep: vi.fn(() => null) }));
vi.mock("@/components/builder/CeremonyNoteStep", () => ({ CeremonyNoteStep }));

// Mission 042 — A09, mocked the same way and for the same reasons as
// the Ceremony screens above.
const { TraditionsStep } = vi.hoisted(() => ({ TraditionsStep: vi.fn(() => null) }));
vi.mock("@/components/builder/TraditionsStep", () => ({ TraditionsStep }));

// Mission 044 — the combined A10+A11+A12 sheet, mocked the same way and
// for the same reasons as TraditionsStep above (replaces Mission 043's
// own A10-only PersonWordsStep mock).
const { PersonSheetStep } = vi.hoisted(() => ({ PersonSheetStep: vi.fn(() => null) }));
vi.mock("@/components/builder/PersonSheetStep", () => ({ PersonSheetStep }));

// Builder continuity mission — the Guided Flow's resting screen, which
// replaced the old "not configured yet" dead end. Mocked like every step.
// A13 — the Gallery screen, mocked the same way and for the same reason
// as every other step: this file tests which screen the route returns
// and what it hands it, never the screen's own DOM (GalleryStep.test.tsx).
const { GalleryStep } = vi.hoisted(() => ({ GalleryStep: vi.fn(() => null) }));
vi.mock("@/components/builder/GalleryStep", () => ({ GalleryStep }));
// M7 — A15 « Contributions des proches », même convention : ce que la route rend, jamais le DOM de l'écran.
const { ContributionsStep } = vi.hoisted(() => ({ ContributionsStep: vi.fn(() => null) }));
vi.mock("@/components/builder/ContributionsStep", () => ({ ContributionsStep }));
// VID-06 — A16 « Vos souvenirs en vidéo », même convention.
const { VideoStep } = vi.hoisted(() => ({ VideoStep: vi.fn(() => null) }));
vi.mock("@/components/builder/VideoStep", () => ({ VideoStep }));
// 07-MUSIQUE — A17, whose song is read from the server (never in this test).
const { MusicStep, loadSongStep } = vi.hoisted(() => ({
  MusicStep: vi.fn(() => null),
  loadSongStep: vi.fn(async (memorialId: string) => ({ address: `/builder/${memorialId}/musique`, suspended: false, published: false, song: null })),
}));
vi.mock("@/components/builder/MusicStep", () => ({ MusicStep }));
vi.mock("@/lib/memorial/music/load-song-step", () => ({ loadSongStep }));
// M8-E3 : l'application immédiate des catégories (O9), Server Action familiale.
const { updateContributionCategories } = vi.hoisted(() => ({ updateContributionCategories: vi.fn(async () => ({ status: "ok" })) }));
vi.mock("@/lib/memorial/contributions/family-contribution-actions", () => ({ updateContributionCategories }));
const { resolveGalleryStepData } = vi.hoisted(() => ({
  resolveGalleryStepData: vi.fn(
    (): Promise<{ status: "ready"; thumbnails: Record<string, string | null> } | { status: "corrupted" }> =>
      Promise.resolve({ status: "ready", thumbnails: {} }),
  ),
}));
vi.mock("@/lib/builder/guided-flow/resolve-gallery-step", () => ({ resolveGalleryStepData }));
const { reserveGalleryPhotoUploadAction, finalizeGalleryPhotoUploadAction, retireGalleryPhotoAction, declareGalleryReplacementAction } = vi.hoisted(() => ({
  reserveGalleryPhotoUploadAction: vi.fn(),
  finalizeGalleryPhotoUploadAction: vi.fn(),
  retireGalleryPhotoAction: vi.fn(),
  declareGalleryReplacementAction: vi.fn(),
}));
vi.mock("./gallery-media-actions", () => ({
  reserveGalleryPhotoUploadAction,
  finalizeGalleryPhotoUploadAction,
  retireGalleryPhotoAction,
  declareGalleryReplacementAction,
}));
// 10-B3-B — the Preview's Album lots (owner Server Action, bound to the authorized id).
const { loadOwnerAlbumLotAction } = vi.hoisted(() => ({ loadOwnerAlbumLotAction: vi.fn() }));
vi.mock("./album-actions", () => ({ loadOwnerAlbumLotAction }));

const { GuidedFlowPause } = vi.hoisted(() => ({ GuidedFlowPause: vi.fn(() => null) }));
vi.mock("@/components/builder/GuidedFlowPause", () => ({ GuidedFlowPause }));

// UX-B — the return welcome, and the one read it alone needs.
const { ResumeWelcome } = vi.hoisted(() => ({ ResumeWelcome: vi.fn(() => null) }));
vi.mock("@/components/builder/journey/ResumeWelcome", () => ({ ResumeWelcome }));
const { hasUnpublishedChanges } = vi.hoisted(() => ({
  hasUnpublishedChanges: vi.fn<(memorialId: string, ownerId: string) => Promise<boolean | null>>(async () => false),
}));
vi.mock("@/lib/memorial/unpublished-changes", () => ({ hasUnpublishedChanges }));

// Mission 033 — PAGE C's own server-side data resolution (the section-14
// compensation pass + the initial signed read URL) and the wiring that
// builds its real MediaEngineDeps. Both compose real Mission 030
// primitives this route never re-implements — this file only proves the
// ROUTE calls them with the right arguments and renders what they
// return; resolve-hero-photo-step.test.ts is where their own behaviour
// is actually proven.
// Mission 033 QG follow-up: `reconcileHeroMediaOnResume` is the durable
// retry called on every load PAST the PAGE C gate — defaulted to a
// passthrough (returns `content` unchanged) so every pre-existing test
// below, which does not care about it, keeps working unmodified; tests
// that DO care about it override the mock explicitly.
const { resolveHeroPhotoStepData, reconcileHeroMediaOnResume } = vi.hoisted(() => ({
  resolveHeroPhotoStepData: vi.fn(),
  reconcileHeroMediaOnResume: vi.fn((_deps: unknown, _actor: unknown, _memorialId: string, content: unknown) =>
    Promise.resolve(content),
  ),
}));
vi.mock("@/lib/builder/guided-flow/resolve-hero-photo-step", () => ({
  resolveHeroPhotoStepData,
  reconcileHeroMediaOnResume,
}));

// Mission 034 — PAGE D's own server-side data resolution (the one
// signed read URL it needs, against the already-reconciled content).
// This file only proves the ROUTE calls it correctly and renders what
// it returns; resolve-hero-crop-step.test.ts proves its own behaviour.
const { resolveHeroCropStepData } = vi.hoisted(() => ({ resolveHeroCropStepData: vi.fn() }));
vi.mock("@/lib/builder/guided-flow/resolve-hero-crop-step", () => ({ resolveHeroCropStepData }));

const { createServerMediaEngineDeps } = vi.hoisted(() => ({
  createServerMediaEngineDeps: vi.fn().mockReturnValue({ fake: "media-engine-deps" }),
}));
vi.mock("@/lib/media/server-media-engine", () => ({ createServerMediaEngineDeps }));

const {
  reserveHeroPhotoUploadAction,
  finalizeHeroPhotoUploadAction,
  retireHeroPhotoUploadAction,
} = vi.hoisted(() => ({
  reserveHeroPhotoUploadAction: vi.fn(),
  finalizeHeroPhotoUploadAction: vi.fn(),
  retireHeroPhotoUploadAction: vi.fn(),
}));
vi.mock("./media-actions", () => ({
  reserveHeroPhotoUploadAction,
  finalizeHeroPhotoUploadAction,
  retireHeroPhotoUploadAction,
}));

const { saveSkinVariantAction, saveSkinAction } = vi.hoisted(() => ({
  saveSkinVariantAction: vi.fn(),
  saveSkinAction: vi.fn(),
}));
vi.mock("./hero-reveal-actions", () => ({ saveSkinVariantAction, saveSkinAction }));
vi.mock("./comparison-actions", () => ({ loadMemorialComparisonAction: vi.fn() }));

// Étape 3 — the Preview host is a pass-through here (its own behavior is
// covered by components/builder/preview/BuilderPreviewHost.test.tsx);
// this file only checks which screen it wraps and what the page hands it.
const { BuilderPreviewHost } = vi.hoisted(() => ({ BuilderPreviewHost: vi.fn(() => null) }));
vi.mock("@/components/builder/preview/BuilderPreviewHost", () => ({ BuilderPreviewHost }));

const { loadMemorialPreviewAction } = vi.hoisted(() => ({
  loadMemorialPreviewAction: vi.fn<(memorialId: string) => Promise<{ status: string }>>(() =>
    Promise.resolve({ status: "locked" }),
  ),
}));
vi.mock("./preview-actions", () => ({ loadMemorialPreviewAction }));

// QG 008 Lot 3 — « Publier » is a Server Action bound by the page.
const { publishFromPreviewAction } = vi.hoisted(() => ({
  publishFromPreviewAction: vi.fn(() => Promise.resolve("published")),
}));
vi.mock("./publication-actions", () => ({ publishFromPreviewAction }));
const videoActions = vi.hoisted(() => ({
  loadVideoHostingAction: vi.fn(async () => ({ status: "unavailable" })),
  requestVideoUploadAction: vi.fn(async () => ({ status: "unavailable" })),
  cancelVideoUploadAction: vi.fn(async () => ({ status: "ignored" })),
  removeHostedVideoAction: vi.fn(async () => ({ status: "removed" })),
}));
vi.mock("./video-actions", () => videoActions);

// Imported after every mock above is registered.
const { default: BuilderMemorialPage } = await import("./page");

const MEMORIAL_ID = "memorial-abc";

const VISITOR = { audience: "visitor", identity: null, owner: null, isHeritageAdmin: false };
const OWNER_ACTOR = {
  audience: "owner",
  identity: { id: "auth-a", email: "a@example.test", app_metadata: {} },
  owner: { id: "owner-a", authUserId: "auth-a", email: "a@example.test", createdAt: "", updatedAt: "" },
  isHeritageAdmin: false,
};

const CONFIGURED_MEMORIAL: StoredMemorialConfig = {
  id: MEMORIAL_ID,
  ownerId: "owner-a",
  entitlementId: "entitlement-a",
  memorialType: "person",
  editorialContext: "announcement",
  skin: "intemporel",
  skinVariant: "light",
  language: "fr",
  enabledSections: ["story"],
  status: "draft",
  slug: "real-memorial",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

/** Exactly the row a redemption creates — the family has chosen nothing
 * yet. Mission 011A's normal state, not an error. */
const UNCONFIGURED_MEMORIAL: StoredMemorialConfig = {
  ...CONFIGURED_MEMORIAL,
  editorialContext: null,
  language: null,
  slug: null,
};

/** Mission 023 — T01 is done (language chosen); no editorial context —
 * every new draft since B02-L2 removed T02 (the column stays NULL). */
const LANGUAGE_CHOSEN_BUT_OTHERWISE_UNCONFIGURED: StoredMemorialConfig = {
  ...CONFIGURED_MEMORIAL,
  editorialContext: null,
  language: "es",
  slug: null,
};

/** A pre-B02-L2 memorial: language and a historical editorial context
 * (T02 then existed) recorded, but no later mission has built slug
 * generation yet. The context is never read for routing any more. */
const LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED: StoredMemorialConfig = {
  ...CONFIGURED_MEMORIAL,
  editorialContext: "remembrance",
  language: "es",
  slug: null,
};

/** Mission 032/033/034/035/039/040/042/043/044 — PAGE A, PAGE B, PAGE C,
 * PAGE D, PAGE E, A01, A02, A04, A09 and the combined A10+A11+A12 sheet
 * all genuinely done: a real `displayName`, T04 explicitly skipped
 * (never just inferred from zero dates — QG micro-correction), T05
 * explicitly treated, T06 explicitly completed with a real photo
 * reference, T07 explicitly completed with a real crop attached to that
 * exact photo, T08 explicitly completed (Mission 035's own "Hero
 * reveal" confirmation), A01 explicitly completed with a real
 * announcement text, A02 explicitly skipped, A04 explicitly answered
 * "no" (Mission 040 — A05-A08 stay non-applicable, so no further
 * ceremony data is needed for this shared fixture), A09 explicitly
 * skipped (Mission 042 — reached immediately after A04 = no, with
 * nothing entered), and A10/A11/A12 explicitly skipped too (Mission
 * 044 — the combined sheet always resolves all three together, reached
 * immediately after A09, with nothing entered; A01/A02/A04/A09/A10/A11/
 * A12 only apply to `CONFIGURED_MEMORIAL`'s own `announcement` context,
 * but a completed/skipped StepRecord is simply inert, unread data for a
 * `remembrance` memorial, so the same draft still works for both).
 * Paired with a memorial that has a language and an editorial context,
 * this draft resumes straight past every gate — exactly what every
 * pre-039/pre-040/pre-042/pre-044 test below that expects to reach
 * BuilderShell (or the T02/"not configured yet" fallthrough) still
 * needs. See the "Mission 032"/"Mission 033"/"Mission 034"/"Mission
 * 035"/"Mission 039"/"Mission 040"/"Mission 042"/"Mission 044" describe
 * blocks for the drafts that deliberately do NOT satisfy these gates. */
const REAL_DRAFT_CONTENT_BASE = {
  hero: {
    displayName: "Real content",
    birth: null,
    death: null,
    shortPhrase: null,
    photo: {
      mediaId: "cccccccc-cccc-4ccc-8ccc-000000000001",
      crop: { focalX: 0.5, focalY: 0.5, zoom: 1 },
    },
  },
  deathNotice: {
    announcementText: "C'est avec tristesse que nous annonçons son départ.",
    precisions: {
      generalLocation: null,
      familyMessage: null,
      thought: null,
      quote: null,
      other: null,
    },
  },
  guidedFlow: {
    T04: { status: "skipped" },
    T05: { status: "skipped" },
    T06: { status: "completed" },
    T07: { status: "completed" },
    T08: { status: "completed" },
    A01: { status: "completed" },
    A02: { status: "skipped" },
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

/** Mission 039B — A03 needs its own real, deterministic fingerprint (its
 * `StepRecord.answer`, never a hand-picked string) to read as genuinely
 * verified — computed here exactly the way `commitA03` itself would. */
const REAL_DRAFT: MemorialVersion = {
  content: {
    ...REAL_DRAFT_CONTENT_BASE,
    guidedFlow: {
      ...REAL_DRAFT_CONTENT_BASE.guidedFlow,
      A03: {
        status: "completed",
        answer: deathNoticePreviewFingerprint(REAL_DRAFT_CONTENT_BASE as unknown as MemorialContent),
      },
    },
  } as MemorialVersion["content"],
  updatedAt: "2026-01-01T00:00:00.000Z",
};

/** B02-L2 — A00 is asked of every family right after identity: the
 * PAGE B-E fixtures below carry an explicit "no" so they reach the Hero
 * steps they exercise (the Hero never depends on the answer). */
const A00_NO = { status: "completed", answer: "no" } as const;

/** The same draft with A00 overwritten — every other record and content
 * key (the notice already written included) kept untouched. */
function withA00(version: MemorialVersion, record: { status: "completed" | "skipped"; answer: string }): MemorialVersion {
  const guidedFlow = (version.content as { guidedFlow?: Record<string, unknown> }).guidedFlow ?? {};
  return { ...version, content: { ...version.content, guidedFlow: { ...guidedFlow, A00: { ...record } } } as MemorialVersion["content"] };
}

function paramsFor(memorialId: string) {
  return Promise.resolve({ memorialId });
}

/** The page's raw return — the `BuilderPreviewHost` wrapper included.
 * `search` — the URL's query (B03: `{ etape: "…" }` opens a revision). */
async function callPageRaw(memorialId = MEMORIAL_ID, search: Record<string, string | string[] | undefined> = {}) {
  return BuilderMemorialPage({ params: paramsFor(memorialId), searchParams: Promise.resolve(search) });
}

/** The screen the page shows, unwrapped from its Étape 3 Preview host
 * (every pre-existing assertion below is about the screen itself). */
async function callPage(memorialId = MEMORIAL_ID, search: Record<string, string | string[] | undefined> = {}) {
  const result = await callPageRaw(memorialId, search);
  return result.type === BuilderPreviewHost ? result.props.children : result;
}

describe("BuilderMemorialPage — no session", () => {
  beforeEach(() => {
    getHeritageActor.mockReset();
    authorizeMemorialForRequest.mockReset();
    resumeBuilderSession.mockReset();
    notFound.mockClear();
    redirect.mockClear();
    BuilderShell.mockClear();
  });

  it("redirects to /login with a return path, and never touches ownership or draft data", async () => {
    getHeritageActor.mockResolvedValue(VISITOR);

    await expect(callPage()).rejects.toThrow(`REDIRECT:/login?next=/builder/${MEMORIAL_ID}`);

    expect(authorizeMemorialForRequest).not.toHaveBeenCalled();
    expect(resumeBuilderSession).not.toHaveBeenCalled();
  });
});

describe("BuilderMemorialPage — access denied (no Owner, wrong Owner, or no such memorial)", () => {
  beforeEach(() => {
    getHeritageActor.mockReset();
    authorizeMemorialForRequest.mockReset();
    resumeBuilderSession.mockReset();
    notFound.mockClear();
    redirect.mockClear();
    BuilderShell.mockClear();
  });

  it("renders nothing private and never calls resumeBuilderSession when authorization is denied", async () => {
    getHeritageActor.mockResolvedValue(OWNER_ACTOR);
    authorizeMemorialForRequest.mockResolvedValue({ status: "denied" });

    await expect(callPage()).rejects.toThrow("NOT_FOUND");

    expect(authorizeMemorialForRequest).toHaveBeenCalledWith(MEMORIAL_ID);
    expect(resumeBuilderSession).not.toHaveBeenCalled();
    expect(BuilderShell).not.toHaveBeenCalled();
  });

  it("is denied the same way for Owner A on Owner B's memorial as for a session with no Owner at all", async () => {
    // authorizeMemorialForRequest is the single, already-tested boundary
    // that decides this (lib/auth/heritage-session.test.ts /
    // lib/auth/memorial-access.test.ts) — this route must simply obey
    // its answer, uniformly, whatever the underlying reason.
    getHeritageActor.mockResolvedValue(OWNER_ACTOR);
    authorizeMemorialForRequest.mockResolvedValue({ status: "denied" });

    await expect(callPage("someone-elses-memorial")).rejects.toThrow("NOT_FOUND");
    expect(resumeBuilderSession).not.toHaveBeenCalled();
  });
});

describe("BuilderMemorialPage — granted access", () => {
  beforeEach(() => {
    getHeritageActor.mockReset();
    authorizeMemorialForRequest.mockReset();
    resumeBuilderSession.mockReset();
    notFound.mockClear();
    redirect.mockClear();
    BuilderShell.mockClear();
    LanguageStep.mockClear();
    WelcomeStep.mockClear();
    AnnouncementChoiceStep.mockClear();
    HeroIdentityStep.mockClear();
    HeroPhraseStep.mockClear();
    HeroPhotoStep.mockClear();
    HeroCropStep.mockClear();
    HeroRevealStep.mockClear();
    saveSkinVariantAction.mockClear();
    saveSkinAction.mockClear();
    resolveHeroPhotoStepData.mockReset();
    resolveHeroCropStepData.mockReset();
    reconcileHeroMediaOnResume.mockReset();
    reconcileHeroMediaOnResume.mockImplementation(
      (_deps: unknown, _actor: unknown, _memorialId: string, content: unknown) => Promise.resolve(content),
    );
    createServerMediaEngineDeps.mockClear();
    reserveHeroPhotoUploadAction.mockClear();
    finalizeHeroPhotoUploadAction.mockClear();
    retireHeroPhotoUploadAction.mockClear();
    GalleryStep.mockClear();
    resolveGalleryStepData.mockClear();
    reserveGalleryPhotoUploadAction.mockClear();
    finalizeGalleryPhotoUploadAction.mockClear();
    retireGalleryPhotoAction.mockClear();
    SupabaseMemorialConfigRepository.mockClear();
    saveDraftAction.mockClear();
    hasUnpublishedChanges.mockClear();
    saveLanguageAction.mockClear();
    draftRepositoryInstance.saveDraftContent.mockReset();
  });

  // QG 008 Lot 3 v4 — the first publication now generates the public slug:
  // a slug must never switch the route to the Mission 003 BuilderShell.
  it.each([
    ["a draft that already has a slug", CONFIGURED_MEMORIAL],
    ["a PUBLISHED memorial (slug generated at first publication)", { ...CONFIGURED_MEMORIAL, status: "published" as const }],
  ])("resumes the real, authorized memorial: %s rests on the Guided Flow pause, never BuilderShell", async (_label, memorial) => {
    getHeritageActor.mockResolvedValue(OWNER_ACTOR);
    authorizeMemorialForRequest.mockResolvedValue({
      status: "granted",
      ownerId: "owner-a",
      memorialId: MEMORIAL_ID,
    });
    resumeBuilderSession.mockResolvedValue({
      status: "resumable",
      memorial,
      draft: REAL_DRAFT,
    });
    BuilderShell.mockClear();

    const result = await callPage();

    expect(resumeBuilderSession).toHaveBeenCalledWith(expect.anything(), MEMORIAL_ID);
    expect(BuilderShell).not.toHaveBeenCalled();
    expect(result.type).not.toBe(BuilderShell);
    // Wrapped by the Preview host (unwrapped by callPage), exactly like the slug-less pause.
    expect(result.type).toBe(GuidedFlowPause);
    expect(result.props).toMatchObject({ language: "fr", openPreview: true });
  });

  it("reads the memorial through the narrow config port, never the composing repository", async () => {
    getHeritageActor.mockResolvedValue(OWNER_ACTOR);
    authorizeMemorialForRequest.mockResolvedValue({
      status: "granted",
      ownerId: "owner-a",
      memorialId: MEMORIAL_ID,
    });
    resumeBuilderSession.mockResolvedValue({
      status: "resumable",
      memorial: CONFIGURED_MEMORIAL,
      draft: REAL_DRAFT,
    });

    await callPage();

    expect(SupabaseMemorialConfigRepository).toHaveBeenCalledOnce();
    const [deps] = resumeBuilderSession.mock.calls[0];
    expect(deps).toHaveProperty("memorialConfigRepository");
    expect(deps).toHaveProperty("draftRepository");
    expect(deps).not.toHaveProperty("memorialRepository");
  });

  it("binds the resting screen's host to the AUTHORIZED memorialId (Preview, publication, journey path) — Lot 3 v4", async () => {
    getHeritageActor.mockResolvedValue(OWNER_ACTOR);
    // The authorization deliberately returns a different id from the one
    // in the URL: the bound action must follow the verified one.
    authorizeMemorialForRequest.mockResolvedValue({
      status: "granted",
      ownerId: "owner-a",
      memorialId: "authorized-id",
    });
    resumeBuilderSession.mockResolvedValue({
      status: "resumable",
      memorial: CONFIGURED_MEMORIAL,
      draft: REAL_DRAFT,
    });

    const raw = await callPageRaw();

    // The step screens' own persist bindings to the authorized id are covered
    // per step below; the resting screen saves nothing and is bound by its host.
    expect(raw.type).toBe(BuilderPreviewHost);
    expect(raw.props.children.type).toBe(GuidedFlowPause);
    expect(raw.props.children.props).not.toHaveProperty("persist");
    expect(raw.props.journey.builderPath).toBe("/builder/authorized-id");
    await raw.props.loadPreview();
    expect(loadMemorialPreviewAction).toHaveBeenLastCalledWith("authorized-id");
  });

  it("never hands the client a closure over a server-side repository — the draft repository is never called from the page", async () => {
    getHeritageActor.mockResolvedValue(OWNER_ACTOR);
    authorizeMemorialForRequest.mockResolvedValue({
      status: "granted",
      ownerId: "owner-a",
      memorialId: MEMORIAL_ID,
    });
    resumeBuilderSession.mockResolvedValue({
      status: "resumable",
      memorial: CONFIGURED_MEMORIAL,
      draft: REAL_DRAFT,
    });

    const result = await callPage();
    expect(result.type).toBe(GuidedFlowPause);
    expect(result.props).not.toHaveProperty("persist");

    // Rendering built a repository for the READ path only; the write
    // path goes through the Server Action, which builds its own client
    // per call and re-authorizes there.
    expect(draftRepositoryInstance.saveDraftContent).not.toHaveBeenCalled();
  });

  it("never renders the Builder for a memorial the family has not configured yet (editorialContext still NULL)", async () => {
    getHeritageActor.mockResolvedValue(OWNER_ACTOR);
    authorizeMemorialForRequest.mockResolvedValue({
      status: "granted",
      ownerId: "owner-a",
      memorialId: MEMORIAL_ID,
    });
    resumeBuilderSession.mockResolvedValue({
      status: "resumable",
      memorial: UNCONFIGURED_MEMORIAL,
      draft: REAL_DRAFT,
    });

    const result = await callPage();

    expect(BuilderShell).not.toHaveBeenCalled();
    expect(result.type).not.toBe(BuilderShell);
  });

  describe("Mission 023 — T01 (language not yet chosen)", () => {
    it("renders LanguageStep instead of BuilderShell when language is NULL", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: UNCONFIGURED_MEMORIAL,
        draft: REAL_DRAFT,
      });

      const result = await callPage();

      expect(result.type).toBe(LanguageStep);
      expect(BuilderShell).not.toHaveBeenCalled();
    });

    it("wires LanguageStep's persist to saveLanguageAction, bound to the AUTHORIZED memorialId", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      // Deliberately a different id from the URL, same technique as the
      // equivalent saveDraftAction test above: the bound action must
      // follow the verified id, never the raw one.
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: "authorized-id",
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: UNCONFIGURED_MEMORIAL,
        draft: REAL_DRAFT,
      });

      const result = await callPage();
      await result.props.persist("fr");

      expect(saveLanguageAction).toHaveBeenCalledExactlyOnceWith("authorized-id", null, "fr");
    });

    it("never renders LanguageStep once a language has already been recorded — T01 is never re-posed", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL, // language: "fr"
        draft: REAL_DRAFT,
      });

      const result = await callPage();

      expect(LanguageStep).not.toHaveBeenCalled();
      expect(result.type).not.toBe(LanguageStep);
    });

    it("resumes straight past T01 when only the language has been chosen so far — no T02 any more (B02-L2)", async () => {
      // B02-L2: a memorial with a language but no editorial context (every
      // new draft from now on) goes on through the single route — here,
      // with a draft past every gate, to the Guided Flow pause.
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: REAL_DRAFT,
      });

      const result = await callPage();

      expect(LanguageStep).not.toHaveBeenCalled();
      expect(BuilderShell).not.toHaveBeenCalled();
      expect(result.type).toBe(GuidedFlowPause);
    });
  });

  describe("Builder Welcome — right after T01, only for a draft nobody has started", () => {
    const EMPTY_DRAFT: MemorialVersion = { content: {}, updatedAt: "2026-01-01T00:00:00.000Z" };

    function resumeWith(memorial: StoredMemorialConfig, draft: MemorialVersion) {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({ status: "resumable", memorial, draft });
    }

    it("renders WelcomeStep once the language is chosen, on an empty draft with no editorial context", async () => {
      resumeWith(LANGUAGE_CHOSEN_BUT_OTHERWISE_UNCONFIGURED, EMPTY_DRAFT);

      const result = await callPage();

      expect(result.type).toBe(WelcomeStep);
      expect(result.props.language).toBe("es");
      expect(result.props.content).toEqual({});
    });

    it("wires WelcomeStep's persist to saveDraftAction, bound to the AUTHORIZED memorialId, with the Preview off", async () => {
      resumeWith(LANGUAGE_CHOSEN_BUT_OTHERWISE_UNCONFIGURED, EMPTY_DRAFT);

      const raw = await callPageRaw();
      const result = await callPage();
      await result.props.persist({ welcome: { status: "completed" } });

      expect(raw.props.available).toBe(false);
      expect(saveDraftAction).toHaveBeenCalledWith(MEMORIAL_ID, { welcome: { status: "completed" } });
    });

    it("asks WelcomeStep to record the empty Hero (QG 008 Lot 2: the marker is no authorized durable edit)", async () => {
      resumeWith(LANGUAGE_CHOSEN_BUT_OTHERWISE_UNCONFIGURED, EMPTY_DRAFT);

      const result = await callPage();

      expect(result.type).toBe(WelcomeStep);
      expect(result.props.record).toBe("emptyHero");
    });

    it("moves on to identity (PAGE A) once the empty Hero is saved — the Welcome never loops", async () => {
      resumeWith(LANGUAGE_CHOSEN_BUT_OTHERWISE_UNCONFIGURED, {
        content: { hero: { displayName: null, birth: null, death: null, shortPhrase: null, photo: null } } as MemorialVersion["content"],
        updatedAt: "2026-01-01T00:00:00.000Z",
      });

      const result = await callPage();

      expect(result.type).toBe(HeroIdentityStep);
      expect(WelcomeStep).not.toHaveBeenCalled();
    });

    it("never shows before T01: a memorial without a language still gets LanguageStep", async () => {
      resumeWith(UNCONFIGURED_MEMORIAL, EMPTY_DRAFT);

      const result = await callPage();

      expect(result.type).toBe(LanguageStep);
      expect(WelcomeStep).not.toHaveBeenCalled();
    });

    it("moves on to identity (PAGE A) once the Welcome marker is saved — never shown twice, no T02 (B02-L2)", async () => {
      resumeWith(LANGUAGE_CHOSEN_BUT_OTHERWISE_UNCONFIGURED, {
        content: { welcome: { status: "completed" } } as MemorialVersion["content"],
        updatedAt: "2026-01-01T00:00:00.000Z",
      });

      const result = await callPage();

      expect(result.type).toBe(HeroIdentityStep);
      expect(WelcomeStep).not.toHaveBeenCalled();
    });

    it("never shows on a resumed draft that already holds content", async () => {
      resumeWith(LANGUAGE_CHOSEN_BUT_OTHERWISE_UNCONFIGURED, REAL_DRAFT);
      await callPage();
      expect(WelcomeStep).not.toHaveBeenCalled();
    });

    it("never shows once an editorial context is recorded, even on an empty draft", async () => {
      resumeWith(LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED, EMPTY_DRAFT);
      await callPage();
      expect(WelcomeStep).not.toHaveBeenCalled();
    });
  });

  describe("B02-L2 — T02 (« Annonce & Hommage » / « Mémoire & Hommage ») is gone", () => {
    function resumeWith(memorial: StoredMemorialConfig, draft: MemorialVersion) {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({ status: "resumable", memorial, draft });
    }

    const AFTER_WELCOME: MemorialVersion = {
      content: { welcome: { status: "completed" } } as MemorialVersion["content"],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    it("Langue → Bienvenue → Identité: a memorial with no editorial context goes straight to PAGE A", async () => {
      resumeWith(LANGUAGE_CHOSEN_BUT_OTHERWISE_UNCONFIGURED, AFTER_WELCOME);

      const result = await callPage();

      expect(result.type).toBe(HeroIdentityStep);
      expect(result.props.language).toBe("es");
    });

    it("a historical editorial context (announcement or remembrance) changes nothing about the route", async () => {
      for (const editorialContext of ["announcement", "remembrance", null] as const) {
        resumeWith({ ...LANGUAGE_CHOSEN_BUT_OTHERWISE_UNCONFIGURED, editorialContext }, REAL_DRAFT);
        const result = await callPage();
        expect(result.type).toBe(GuidedFlowPause);
      }
    });

    it("resumes past every gate (to the Guided Flow pause) when language is chosen but slug is not, whatever the context", async () => {
      resumeWith(LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED, REAL_DRAFT);

      const result = await callPage();

      expect(LanguageStep).not.toHaveBeenCalled();
      expect(BuilderShell).not.toHaveBeenCalled();
      // Localized in the family's own already-chosen language (Spanish
      // in this fixture), not hard-coded French.
      expect(result.type).toBe(GuidedFlowPause);
      expect(result.props.language).toBe("es");
    });

    it("no step receives an editorial context any more", async () => {
      resumeWith(LANGUAGE_CHOSEN_BUT_OTHERWISE_UNCONFIGURED, AFTER_WELCOME);
      const result = await callPage();
      expect(result.props).not.toHaveProperty("editorialContext");
    });
  });

  describe("Mission 032 — PAGE A (T03 + T04) and PAGE B (T05)", () => {
    /** Language + editorial context both chosen (T01/T02 done), but the
     * Hero has no displayName yet — the normal state right after T02. */
    const DRAFT_WITHOUT_HERO: MemorialVersion = {
      content: {},
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    /** QG micro-correction fixture: a `displayName` that was only ever
     * autosaved while typing — zero dates, and the family never clicked
     * Continue on PAGE A (e.g. the browser was closed mid-visit). This
     * must NOT read as "PAGE A done": T04 has genuinely not been
     * resolved either way yet. */
    const DRAFT_WITH_NAME_ONLY_AUTOSAVED: MemorialVersion = {
      content: {
        hero: { displayName: "Jean Dupont", birth: null, death: null, shortPhrase: null, photo: null },
      } as MemorialVersion["content"],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    /** QG final correction fixture: a `displayName` AND a `birth` date,
     * both only ever autosaved while typing — the family never clicked
     * Continue. A date sitting in the field is draft content, not yet a
     * decision, so this must NOT read as "PAGE A done" either. */
    const DRAFT_WITH_NAME_AND_DATE_AUTOSAVED: MemorialVersion = {
      content: {
        hero: {
          displayName: "Jean Dupont",
          birth: { precision: "year", year: 1950 },
          death: null,
          shortPhrase: null,
          photo: null,
        },
      } as MemorialVersion["content"],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    /** T03 done (a real displayName), T04 genuinely resolved via an
     * explicit Continue click with zero dates (`commitPageA`'s own
     * write), T05 never treated — PAGE A behind the family for real,
     * PAGE B still ahead. */
    const DRAFT_WITH_NAME_AND_T04_SKIPPED: MemorialVersion = {
      content: {
        hero: { displayName: "Jean Dupont", birth: null, death: null, shortPhrase: null, photo: null },
        guidedFlow: { A00: A00_NO, T04: { status: "skipped" } },
      } as MemorialVersion["content"],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    /** T04 genuinely resolved via an explicit Continue click WITH a
     * real date present at that moment — "completed", T05 never
     * treated — PAGE A behind the family for real, PAGE B still ahead. */
    const DRAFT_WITH_NAME_AND_T04_COMPLETED: MemorialVersion = {
      content: {
        hero: {
          displayName: "Jean Dupont",
          birth: { precision: "year", year: 1950 },
          death: null,
          shortPhrase: null,
          photo: null,
        },
        guidedFlow: { A00: A00_NO, T04: { status: "completed" } },
      } as MemorialVersion["content"],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    /** T04 explicitly skipped, THEN a date was added afterwards (e.g.
     * the family came back and typed a birth year) without a second
     * Continue click — T04 must flip to "completed" live. */
    const DRAFT_WITH_T04_SKIPPED_THEN_DATE_ADDED: MemorialVersion = {
      content: {
        hero: {
          displayName: "Jean Dupont",
          birth: { precision: "year", year: 1950 },
          death: null,
          shortPhrase: null,
          photo: null,
        },
        guidedFlow: { A00: A00_NO, T04: { status: "skipped" } },
      } as MemorialVersion["content"],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    /** A `content.hero` that fails Mission 031's own validation —
     * real, existing data that is malformed, not merely empty. */
    const DRAFT_WITH_CORRUPTED_HERO: MemorialVersion = {
      content: { hero: "not an object" } as unknown as MemorialVersion["content"],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    it("renders HeroIdentityStep (PAGE A) once T01/T02 are done but the Hero has no displayName yet", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITHOUT_HERO,
      });

      const result = await callPage();

      expect(result.type).toBe(HeroIdentityStep);
      expect(HeroPhraseStep).not.toHaveBeenCalled();
      expect(BuilderShell).not.toHaveBeenCalled();
    });

    it("renders HeroIdentityStep (PAGE A) for a corrupted stored Hero too — never silently skipped", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_CORRUPTED_HERO,
      });

      const result = await callPage();

      expect(result.type).toBe(HeroIdentityStep);
      expect(result.props.content).toEqual(DRAFT_WITH_CORRUPTED_HERO.content);
    });

    it("wires HeroIdentityStep's persist to saveDraftAction, bound to the AUTHORIZED memorialId, and passes the real editorialContext/content", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: "authorized-id",
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITHOUT_HERO,
      });

      const result = await callPage();
      expect(result.props.language).toBe("es");
      expect(result.props).not.toHaveProperty("editorialContext");
      expect(result.props.content).toEqual(DRAFT_WITHOUT_HERO.content);

      const newContent = { hero: { displayName: "Edited" } };
      await result.props.persist(newContent);
      expect(saveDraftAction).toHaveBeenCalledExactlyOnceWith("authorized-id", newContent);
    });

    it("QG micro-correction: STILL renders HeroIdentityStep (PAGE A) for a name-only autosave — zero dates, no Continue click yet", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_NAME_ONLY_AUTOSAVED,
      });

      const result = await callPage();

      // A displayName alone is not proof T04 was ever treated — the
      // family may have simply closed the browser before clicking
      // Continue. Resuming must land them back on PAGE A, never on
      // PAGE B (which would silently treat the empty date fields as a
      // deliberate skip they never made).
      expect(result.type).toBe(HeroIdentityStep);
      expect(HeroPhraseStep).not.toHaveBeenCalled();
    });

    it("QG final correction: STILL renders HeroIdentityStep (PAGE A) for a name+date autosave — a date alone is not a decision, no Continue click yet", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_NAME_AND_DATE_AUTOSAVED,
      });

      const result = await callPage();

      // An autosaved date is still just draft content — only an actual
      // Continue click (commitPageA) resolves T04, so this must resume
      // on PAGE A, not jump ahead to PAGE B.
      expect(result.type).toBe(HeroIdentityStep);
      expect(HeroPhraseStep).not.toHaveBeenCalled();
    });

    it("resumes on PAGE B once the family clicked Continue on PAGE A WITH a date — T04 'completed'", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_NAME_AND_T04_COMPLETED,
      });

      const result = await callPage();

      expect(result.type).toBe(HeroPhraseStep);
      expect(HeroIdentityStep).not.toHaveBeenCalled();
    });

    it("resumes on PAGE B (not PAGE A) once T04 — previously skipped — flips to 'completed' after the family adds a date, with no second Continue click", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_T04_SKIPPED_THEN_DATE_ADDED,
      });

      const result = await callPage();

      expect(result.type).toBe(HeroPhraseStep);
      expect(HeroIdentityStep).not.toHaveBeenCalled();
    });

    it("never renders HeroIdentityStep once T04 has been genuinely resolved (an explicit skip) — T03/T04 are never re-posed", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_NAME_AND_T04_SKIPPED,
      });

      const result = await callPage();

      expect(HeroIdentityStep).not.toHaveBeenCalled();
      expect(result.type).not.toBe(HeroIdentityStep);
    });

    it("renders HeroPhraseStep (PAGE B) once T04 was explicitly skipped and T05 has never been treated", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_NAME_AND_T04_SKIPPED,
      });

      const result = await callPage();

      expect(result.type).toBe(HeroPhraseStep);
      expect(BuilderShell).not.toHaveBeenCalled();
    });

    it("wires HeroPhraseStep's persist to saveDraftAction, bound to the AUTHORIZED memorialId, and passes the real editorialContext/content", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: "authorized-id",
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_NAME_AND_T04_SKIPPED,
      });

      const result = await callPage();
      expect(result.props.language).toBe("es");
      expect(result.props).not.toHaveProperty("editorialContext");
      expect(result.props.content).toEqual(DRAFT_WITH_NAME_AND_T04_SKIPPED.content);

      const newContent = { hero: { displayName: "Jean Dupont", shortPhrase: "Un homme bon" } };
      await result.props.persist(newContent);
      expect(saveDraftAction).toHaveBeenCalledExactlyOnceWith("authorized-id", newContent);
    });

    it("never renders HeroPhraseStep once T05 has already been treated — resumes straight to the next gate", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED, // slug still null
        draft: REAL_DRAFT, // T03 + T05 + T06 + T07 all already done
      });

      const result = await callPage();

      expect(HeroPhraseStep).not.toHaveBeenCalled();
      expect(HeroIdentityStep).not.toHaveBeenCalled();
      expect(HeroPhotoStep).not.toHaveBeenCalled();
      expect(HeroCropStep).not.toHaveBeenCalled();
      expect(BuilderShell).not.toHaveBeenCalled();
      // Falls through to the existing T02-era notice — no later Guided
      // Flow step exists past T07 (Mission 034's own final trunk steps
      // — P01/V02/... — are a later mission's job, not built here).
      expect(result.type).toBe(GuidedFlowPause);
    });
  });

  describe("Mission 033 — PAGE C (T06 photo Hero)", () => {
    /** PAGE A and PAGE B both genuinely done (same shape as REAL_DRAFT's
     * own Hero portion), but T06 has never been treated — the normal
     * state right after PAGE B. */
    const DRAFT_WITH_PAGE_B_DONE_NO_PHOTO: MemorialVersion = {
      content: {
        hero: { displayName: "Jean Dupont", birth: null, death: null, shortPhrase: null, photo: null },
        guidedFlow: { A00: A00_NO, T04: { status: "skipped" }, T05: { status: "skipped" } },
      } as MemorialVersion["content"],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    const RESOLVED_PHOTO_DATA = {
      content: DRAFT_WITH_PAGE_B_DONE_NO_PHOTO.content,
      initialPhoto: null,
    };

    it("never calls resolveHeroPhotoStepData while PAGE A/PAGE B are still ahead of the family", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: { content: {}, updatedAt: "2026-01-01T00:00:00.000Z" }, // T03 not even started
      });

      const result = await callPage();

      expect(result.type).toBe(HeroIdentityStep);
      expect(resolveHeroPhotoStepData).not.toHaveBeenCalled();
      expect(HeroPhotoStep).not.toHaveBeenCalled();
    });

    it("renders HeroPhotoStep (PAGE C) once PAGE A/PAGE B are done and T06 has never been treated", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_PAGE_B_DONE_NO_PHOTO,
      });
      resolveHeroPhotoStepData.mockResolvedValue(RESOLVED_PHOTO_DATA);

      const result = await callPage();

      expect(result.type).toBe(HeroPhotoStep);
      expect(HeroIdentityStep).not.toHaveBeenCalled();
      expect(HeroPhraseStep).not.toHaveBeenCalled();
      expect(BuilderShell).not.toHaveBeenCalled();
    });

    it("resolves PAGE C's data with the real actor, the AUTHORIZED memorialId and the draft content", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: "authorized-id",
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_PAGE_B_DONE_NO_PHOTO,
      });
      resolveHeroPhotoStepData.mockResolvedValue(RESOLVED_PHOTO_DATA);

      await callPage();

      expect(resolveHeroPhotoStepData).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ mediaEngine: { fake: "media-engine-deps" } }),
        OWNER_ACTOR,
        "authorized-id",
        DRAFT_WITH_PAGE_B_DONE_NO_PHOTO.content,
      );
    });

    it("renders HeroPhotoStep with the content/initialPhoto resolveHeroPhotoStepData returned — never the raw, unreconciled draft content", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_PAGE_B_DONE_NO_PHOTO,
      });
      const reconciledData = {
        content: { hero: { displayName: "Jean Dupont", photo: { mediaId: "reconciled-id", crop: null } } },
        initialPhoto: {
          media: { id: "reconciled-id", purpose: "hero", status: "ready" },
          readUrl: "https://storage.test/signed/reconciled",
        },
      };
      resolveHeroPhotoStepData.mockResolvedValue(reconciledData);

      const result = await callPage();

      expect(result.props.content).toBe(reconciledData.content);
      expect(result.props.initialPhoto).toBe(reconciledData.initialPhoto);
      expect(result.props.language).toBe("es");
      expect(result.props).not.toHaveProperty("editorialContext");
    });

    it("wires persist/reserveUpload/finalizeUpload/retireUpload to the AUTHORIZED memorialId, never the raw URL segment", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: "authorized-id",
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_PAGE_B_DONE_NO_PHOTO,
      });
      resolveHeroPhotoStepData.mockResolvedValue(RESOLVED_PHOTO_DATA);

      const result = await callPage("claimed-id");

      const newContent = { hero: { displayName: "Jean Dupont" } };
      await result.props.persist(newContent);
      expect(saveDraftAction).toHaveBeenCalledExactlyOnceWith("authorized-id", newContent);

      await result.props.reserveUpload("image/jpeg");
      expect(reserveHeroPhotoUploadAction).toHaveBeenCalledExactlyOnceWith(
        "authorized-id",
        "image/jpeg",
      );

      await result.props.finalizeUpload("some-media-id");
      expect(finalizeHeroPhotoUploadAction).toHaveBeenCalledExactlyOnceWith(
        "authorized-id",
        "some-media-id",
      );

      await result.props.retireUpload("old-media-id");
      expect(retireHeroPhotoUploadAction).toHaveBeenCalledExactlyOnceWith(
        "authorized-id",
        "old-media-id",
      );
    });

    it("never renders HeroPhotoStep once T06 has already been explicitly completed — resumes straight to the next gate", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED, // slug still null
        draft: REAL_DRAFT, // T03 + T05 + T06 + T07 all already done
      });

      const result = await callPage();

      expect(HeroPhotoStep).not.toHaveBeenCalled();
      expect(resolveHeroPhotoStepData).not.toHaveBeenCalled();
      // T07 is also already done on REAL_DRAFT (Mission 034) — PAGE D
      // is skipped straight past too.
      expect(HeroCropStep).not.toHaveBeenCalled();
      expect(resolveHeroCropStepData).not.toHaveBeenCalled();
      expect(BuilderShell).not.toHaveBeenCalled();
      // Falls through to the existing T02-era notice — no later Guided
      // Flow step exists past T07 that this codebase has built yet.
      expect(result.type).toBe(GuidedFlowPause);
      // QG follow-up: T06 being completed does NOT stop the durable
      // retire retry — a stale, non-canonical ready hero media must
      // still be able to get cleaned up on this exact load.
      expect(reconcileHeroMediaOnResume).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ mediaEngine: { fake: "media-engine-deps" } }),
        OWNER_ACTOR,
        MEMORIAL_ID,
        REAL_DRAFT.content,
      );
    });

    it("rests on the Guided Flow pause (never BuilderShell) once T06 is completed and the memorial is otherwise fully configured", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL, // has a real slug
        draft: REAL_DRAFT,
      });

      const result = await callPage();

      expect(result.type).toBe(GuidedFlowPause);
      expect(BuilderShell).not.toHaveBeenCalled();
      expect(HeroPhotoStep).not.toHaveBeenCalled();
      expect(resolveHeroPhotoStepData).not.toHaveBeenCalled();
      expect(HeroCropStep).not.toHaveBeenCalled();
      expect(resolveHeroCropStepData).not.toHaveBeenCalled();
      // QG follow-up: the durable retire retry still runs on this load
      // too, past T06, exactly like the notice-branch test above.
      expect(reconcileHeroMediaOnResume).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ mediaEngine: { fake: "media-engine-deps" } }),
        OWNER_ACTOR,
        MEMORIAL_ID,
        REAL_DRAFT.content,
      );
    });

    it("QG follow-up: never calls the T06 retry before PAGE A/PAGE B/T06 are all genuinely behind the family", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: { content: {}, updatedAt: "2026-01-01T00:00:00.000Z" }, // T03 not even started
      });

      const result = await callPage();

      expect(result.type).toBe(HeroIdentityStep);
      expect(reconcileHeroMediaOnResume).not.toHaveBeenCalled();
    });

    it("QG follow-up: the resting screen's host receives the RECONCILED content, never the raw pre-reconciliation draft", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL,
        draft: REAL_DRAFT,
      });
      const reconciledContentBase = {
        hero: { ...REAL_DRAFT.content.hero, photo: { mediaId: "adopted-later", crop: null } },
        deathNotice: REAL_DRAFT_CONTENT_BASE.deathNotice,
        // Mission 039/040 — this fixture deliberately carries no T06/T07/
        // T08 guidedFlow entries at all (same as before A01/A02 existed):
        // `needsPageC` being true short-circuits `needsPageD`/`needsPageE`
        // to false, so neither PAGE D nor PAGE E is reached. A01/A02/A03/
        // A04 ARE reached now, though (nothing gates them behind PAGE C
        // the same way), so they need their own StepRecord here to keep
        // falling through to BuilderShell, exactly like every other gate
        // this specific test does not care about.
        guidedFlow: {
          A00: A00_NO,
          A01: { status: "completed" },
          A02: { status: "skipped" },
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
      const reconciledContent = {
        ...reconciledContentBase,
        guidedFlow: {
          ...reconciledContentBase.guidedFlow,
          A03: {
            status: "completed",
            answer: deathNoticePreviewFingerprint(reconciledContentBase as unknown as MemorialContent),
          },
        },
      };
      reconcileHeroMediaOnResume.mockResolvedValue(reconciledContent);

      const raw = await callPageRaw();

      expect(raw.props.children.type).toBe(GuidedFlowPause);
      expect(raw.props.draftContent).toBe(reconciledContent);
      expect(raw.props.draftContent).not.toBe(REAL_DRAFT.content);
      // « Mon parcours » is computed from the same reconciled content.
      expect(raw.props.journey).not.toBeNull();
    });
  });

  describe("Mission 034 — PAGE D (T07 photo crop)", () => {
    /** PAGE A, PAGE B and PAGE C (T06) all genuinely done — a real hero
     * photo linked and confirmed — but T07 has never been treated. The
     * normal state right after PAGE C's own Continue click. */
    const DRAFT_WITH_PAGE_C_DONE_NO_CROP: MemorialVersion = {
      content: {
        hero: {
          displayName: "Jean Dupont",
          birth: null,
          death: null,
          shortPhrase: null,
          photo: { mediaId: "cccccccc-cccc-4ccc-8ccc-000000000001", crop: null },
        },
        guidedFlow: { A00: A00_NO, T04: { status: "skipped" }, T05: { status: "skipped" }, T06: { status: "completed" } },
      } as MemorialVersion["content"],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    const RESOLVED_CROP_DATA = {
      media: { id: "cccccccc-cccc-4ccc-8ccc-000000000001", purpose: "hero", status: "ready" },
      readUrl: "https://storage.test/signed/crop",
    };

    it("never calls resolveHeroCropStepData while PAGE A/PAGE B/PAGE C are still ahead of the family", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: { content: {}, updatedAt: "2026-01-01T00:00:00.000Z" }, // T03 not even started
      });

      const result = await callPage();

      expect(result.type).toBe(HeroIdentityStep);
      expect(resolveHeroCropStepData).not.toHaveBeenCalled();
      expect(HeroCropStep).not.toHaveBeenCalled();
    });

    it("renders HeroCropStep (PAGE D) once PAGE A/PAGE B/PAGE C are done and T07 has never been treated", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_PAGE_C_DONE_NO_CROP,
      });
      resolveHeroCropStepData.mockResolvedValue(RESOLVED_CROP_DATA);

      const result = await callPage();

      expect(result.type).toBe(HeroCropStep);
      expect(HeroIdentityStep).not.toHaveBeenCalled();
      expect(HeroPhraseStep).not.toHaveBeenCalled();
      expect(HeroPhotoStep).not.toHaveBeenCalled();
      expect(BuilderShell).not.toHaveBeenCalled();
    });

    it("resolves PAGE D's data with the real actor, the AUTHORIZED memorialId and the RECONCILED content", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: "authorized-id",
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_PAGE_C_DONE_NO_CROP,
      });
      resolveHeroCropStepData.mockResolvedValue(RESOLVED_CROP_DATA);

      await callPage();

      expect(resolveHeroCropStepData).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ mediaEngine: { fake: "media-engine-deps" } }),
        OWNER_ACTOR,
        "authorized-id",
        DRAFT_WITH_PAGE_C_DONE_NO_CROP.content, // the passthrough reconcileHeroMediaOnResume default.
      );
    });

    it("renders HeroCropStep with the content/photo resolveHeroCropStepData returned", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_PAGE_C_DONE_NO_CROP,
      });
      resolveHeroCropStepData.mockResolvedValue(RESOLVED_CROP_DATA);

      const result = await callPage();

      expect(result.props.content).toBe(DRAFT_WITH_PAGE_C_DONE_NO_CROP.content);
      expect(result.props.photo).toBe(RESOLVED_CROP_DATA);
      expect(result.props.language).toBe("es");
      expect(result.props).not.toHaveProperty("editorialContext");
    });

    it("wires HeroCropStep's persist to saveDraftAction, bound to the AUTHORIZED memorialId", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: "authorized-id",
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_PAGE_C_DONE_NO_CROP,
      });
      resolveHeroCropStepData.mockResolvedValue(RESOLVED_CROP_DATA);

      const result = await callPage("claimed-id");

      const newContent = { hero: { displayName: "Jean Dupont" } };
      await result.props.persist(newContent);
      expect(saveDraftAction).toHaveBeenCalledExactlyOnceWith("authorized-id", newContent);
    });

    it("falls through to the notice when resolveHeroCropStepData finds no usable photo, rather than crashing", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_PAGE_C_DONE_NO_CROP,
      });
      resolveHeroCropStepData.mockResolvedValue(null);

      const result = await callPage();

      expect(HeroCropStep).not.toHaveBeenCalled();
      // B02-L2 — one single route: it falls through to the next gate
      // (A00 = no here, so the ceremony question), never a crash.
      expect(result.type).toBe(CeremonyMomentStep);
    });

    it("never renders HeroCropStep once T07 has already been explicitly completed — resumes straight to the next gate", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED, // slug still null
        draft: REAL_DRAFT, // T03 + T05 + T06 + T07 all already done
      });

      const result = await callPage();

      expect(HeroCropStep).not.toHaveBeenCalled();
      expect(resolveHeroCropStepData).not.toHaveBeenCalled();
      expect(BuilderShell).not.toHaveBeenCalled();
      expect(result.type).toBe(GuidedFlowPause);
    });

    it("rests on the Guided Flow pause (never BuilderShell) once T07 is completed and the memorial is otherwise fully configured", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL, // has a real slug
        draft: REAL_DRAFT,
      });

      const result = await callPage();

      expect(result.type).toBe(GuidedFlowPause);
      expect(BuilderShell).not.toHaveBeenCalled();
      expect(HeroCropStep).not.toHaveBeenCalled();
      expect(resolveHeroCropStepData).not.toHaveBeenCalled();
    });

    it("PAGE D is resolved against the RECONCILED content, never the raw pre-reconciliation draft", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_PAGE_C_DONE_NO_CROP,
      });
      const reconciledContent = {
        hero: { ...DRAFT_WITH_PAGE_C_DONE_NO_CROP.content.hero, photo: { mediaId: "adopted-later", crop: null } },
        guidedFlow: { A00: A00_NO, T04: { status: "skipped" }, T05: { status: "skipped" }, T06: { status: "completed" } },
      };
      reconcileHeroMediaOnResume.mockResolvedValue(reconciledContent);
      resolveHeroCropStepData.mockResolvedValue(RESOLVED_CROP_DATA);

      const result = await callPage();

      expect(result.type).toBe(HeroCropStep);
      expect(result.props.content).toBe(reconciledContent);
      expect(resolveHeroCropStepData).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ mediaEngine: { fake: "media-engine-deps" } }),
        OWNER_ACTOR,
        MEMORIAL_ID,
        reconciledContent,
      );
    });
  });

  describe("Mission 035 — PAGE E (T08 Hero reveal)", () => {
    /** PAGE A through PAGE D all genuinely done — a real crop attached
     * to a real photo — but T08 has never been treated. The normal
     * state right after PAGE D's own Continue click. */
    const DRAFT_WITH_PAGE_D_DONE_NO_REVEAL: MemorialVersion = {
      content: {
        hero: {
          displayName: "Jean Dupont",
          birth: null,
          death: null,
          shortPhrase: null,
          photo: {
            mediaId: "cccccccc-cccc-4ccc-8ccc-000000000001",
            crop: { focalX: 0.5, focalY: 0.5, zoom: 1 },
          },
        },
        guidedFlow: {
          A00: A00_NO,
          T04: { status: "skipped" },
          T05: { status: "skipped" },
          T06: { status: "completed" },
          T07: { status: "completed" },
        },
      } as MemorialVersion["content"],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    const RESOLVED_REVEAL_DATA = {
      media: { id: "cccccccc-cccc-4ccc-8ccc-000000000001", purpose: "hero", status: "ready" },
      readUrl: "https://storage.test/signed/reveal",
    };

    /** T07 not done yet (no crop) — PAGE D's own gate applies, never
     * PAGE E's. */
    const DRAFT_WITH_PAGE_C_DONE_STILL_NO_CROP: MemorialVersion = {
      content: {
        hero: {
          displayName: "Jean Dupont",
          birth: null,
          death: null,
          shortPhrase: null,
          photo: { mediaId: "cccccccc-cccc-4ccc-8ccc-000000000001", crop: null },
        },
        guidedFlow: { A00: A00_NO, T04: { status: "skipped" }, T05: { status: "skipped" }, T06: { status: "completed" } },
      } as MemorialVersion["content"],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    it("never calls resolveHeroCropStepData a second time while PAGE D is still ahead of the family", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_PAGE_C_DONE_STILL_NO_CROP,
      });
      resolveHeroCropStepData.mockResolvedValue(RESOLVED_REVEAL_DATA);

      const result = await callPage();

      expect(result.type).toBe(HeroCropStep);
      expect(resolveHeroCropStepData).toHaveBeenCalledOnce(); // PAGE D's own call, not PAGE E's
      expect(HeroRevealStep).not.toHaveBeenCalled();
    });

    it("renders HeroRevealStep (PAGE E) once PAGE A-D are done and T08 has never been treated", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_PAGE_D_DONE_NO_REVEAL,
      });
      resolveHeroCropStepData.mockResolvedValue(RESOLVED_REVEAL_DATA);

      const result = await callPage();

      expect(result.type).toBe(HeroRevealStep);
      expect(HeroCropStep).not.toHaveBeenCalled();
      expect(BuilderShell).not.toHaveBeenCalled();
    });

    it("resolves PAGE E's photo with the real actor, the AUTHORIZED memorialId and the RECONCILED content", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: "authorized-id",
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_PAGE_D_DONE_NO_REVEAL,
      });
      resolveHeroCropStepData.mockResolvedValue(RESOLVED_REVEAL_DATA);

      await callPage();

      expect(resolveHeroCropStepData).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ mediaEngine: { fake: "media-engine-deps" } }),
        OWNER_ACTOR,
        "authorized-id",
        DRAFT_WITH_PAGE_D_DONE_NO_REVEAL.content,
      );
    });

    it("renders HeroRevealStep with the resolved content/photo/skinVariant and wires both writes", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: "authorized-id",
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: { ...LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED, skinVariant: "light" },
        draft: DRAFT_WITH_PAGE_D_DONE_NO_REVEAL,
      });
      resolveHeroCropStepData.mockResolvedValue(RESOLVED_REVEAL_DATA);

      const result = await callPage("claimed-id");

      expect(result.props.content).toBe(DRAFT_WITH_PAGE_D_DONE_NO_REVEAL.content);
      expect(result.props.photo).toBe(RESOLVED_REVEAL_DATA);
      expect(result.props.initialSkinVariant).toBe("light");
      expect(result.props.language).toBe("es");
      expect(result.props).not.toHaveProperty("editorialContext");

      const newContent = { hero: { displayName: "Jean Dupont" } };
      await result.props.persist(newContent);
      expect(saveDraftAction).toHaveBeenCalledWith("authorized-id", newContent);

      await result.props.saveSkinVariant("dark");
      expect(saveSkinVariantAction).toHaveBeenCalledWith("authorized-id", "light", "dark");

      // 13-L2 — the collections offered (Épure open to every family since the
      // PO decision of 2026-12-15: both, in the offer's order), the stored
      // collection, and the one collection write, bound to the AUTHORIZED
      // memorial and the stored collection as expected value.
      expect(result.props.collections).toEqual(["intemporel", "epure"]);
      expect(result.props.initialSkin).toBe("intemporel");
      await result.props.saveSkin("epure");
      expect(saveSkinAction).toHaveBeenCalledWith("authorized-id", "intemporel", "epure");
    });

    it("falls through to the notice when resolveHeroCropStepData finds no usable photo, rather than crashing", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: DRAFT_WITH_PAGE_D_DONE_NO_REVEAL,
      });
      resolveHeroCropStepData.mockResolvedValue(null);

      const result = await callPage();

      expect(HeroRevealStep).not.toHaveBeenCalled();
      // B02-L2 — one single route: it falls through to the next gate
      // (A00 = no here, so the ceremony question), never a crash.
      expect(result.type).toBe(CeremonyMomentStep);
    });

    it("never renders HeroRevealStep once T08 has already been explicitly completed — resumes straight to the next gate", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED, // slug still null
        draft: REAL_DRAFT, // T03 + T05 + T06 + T07 + T08 all already done
      });

      const result = await callPage();

      expect(HeroRevealStep).not.toHaveBeenCalled();
      expect(BuilderShell).not.toHaveBeenCalled();
      expect(result.type).toBe(GuidedFlowPause);
    });

    it("rests on the Guided Flow pause (never BuilderShell) once T08 is completed and the memorial is otherwise fully configured", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL, // has a real slug
        draft: REAL_DRAFT,
      });

      const result = await callPage();

      expect(result.type).toBe(GuidedFlowPause);
      expect(BuilderShell).not.toHaveBeenCalled();
      expect(HeroRevealStep).not.toHaveBeenCalled();
    });
  });

  describe("A00 — the death-notice choice (after the short phrase, before the photo)", () => {
    const HERO_PHOTO = {
      mediaId: "cccccccc-cccc-4ccc-8ccc-000000000001",
      crop: { focalX: 0.5, focalY: 0.5, zoom: 1 },
    };

    function draft(guidedFlow: Record<string, unknown>, extra: Record<string, unknown> = {}): MemorialVersion {
      return {
        content: {
          hero: { displayName: "Jean Dupont", birth: null, death: null, shortPhrase: null, photo: HERO_PHOTO },
          guidedFlow,
          ...extra,
        } as MemorialVersion["content"],
        updatedAt: "2026-01-01T00:00:00.000Z",
      };
    }

    const HERO_DONE = {
      T04: { status: "skipped" },
      T05: { status: "skipped" },
      T06: { status: "completed" },
      T07: { status: "completed" },
      T08: { status: "completed" },
    };

    function resumeWith(memorial: StoredMemorialConfig, version: MemorialVersion) {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({ status: "granted", ownerId: "owner-a", memorialId: MEMORIAL_ID });
      resumeBuilderSession.mockResolvedValue({ status: "resumable", memorial, draft: version });
    }

    it("renders AnnouncementChoiceStep right after the short phrase, before the photo, for an announcement memorial", async () => {
      const version = draft({ T04: { status: "skipped" }, T05: { status: "skipped" } });
      resumeWith(CONFIGURED_MEMORIAL, version);

      const result = await callPage();

      expect(result.type).toBe(AnnouncementChoiceStep);
      expect(result.props.language).toBe("fr");
      expect(result.props).not.toHaveProperty("editorialContext");
      expect(result.props.content).toBe(version.content);
      expect(HeroPhraseStep).not.toHaveBeenCalled();
    });

    it("wires its persist to saveDraftAction, bound to the AUTHORIZED memorialId", async () => {
      resumeWith(CONFIGURED_MEMORIAL, draft({ T04: { status: "skipped" }, T05: { status: "skipped" } }));

      const result = await callPage();
      await result.props.persist({ guidedFlow: { A00: { status: "completed", answer: "no" } } });

      expect(saveDraftAction).toHaveBeenCalledWith(MEMORIAL_ID, { guidedFlow: { A00: { status: "completed", answer: "no" } } });
    });

    it("is never shown before identity is done", async () => {
      resumeWith(CONFIGURED_MEMORIAL, { content: { welcome: { status: "completed" } } as MemorialVersion["content"], updatedAt: "2026-01-01T00:00:00.000Z" });

      const result = await callPage();

      expect(result.type).toBe(HeroIdentityStep);
      expect(AnnouncementChoiceStep).not.toHaveBeenCalled();
    });

    it.each([["remembrance"], [null]] as const)(
      "B02-L2 — is asked whatever the historical editorial context (%s)",
      async (editorialContext) => {
        resumeWith(
          { ...LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED, editorialContext },
          draft({ T04: { status: "skipped" }, T05: { status: "skipped" } }),
        );

        const result = await callPage();

        expect(result.type).toBe(AnnouncementChoiceStep);
        expect(HeroPhraseStep).not.toHaveBeenCalled();
      },
    );

    it("moves on to the Hero once answered (any of the three answers)", async () => {
      for (const record of [
        { status: "completed", answer: "yes" },
        { status: "completed", answer: "no" },
        { status: "skipped", answer: "later" },
      ]) {
        HeroPhraseStep.mockClear();
        resumeWith(CONFIGURED_MEMORIAL, draft({ T04: { status: "skipped" }, A00: record }));
        const result = await callPage();
        expect(result.type).toBe(HeroPhraseStep);
      }
    });

    it("yes: the death notice (A01) follows the Hero", async () => {
      resumeWith(CONFIGURED_MEMORIAL, draft({ ...HERO_DONE, A00: { status: "completed", answer: "yes" } }));
      const result = await callPage();
      expect(result.type).toBe(DeathNoticeAnnouncementStep);
    });

    it.each([
      ["no", { status: "completed", answer: "no" }],
      ["later", { status: "skipped", answer: "later" }],
    ])("%s: goes straight from the Hero to the ceremony question, no death-notice step", async (_label, record) => {
      resumeWith(CONFIGURED_MEMORIAL, draft({ ...HERO_DONE, A00: record }));

      const result = await callPage();

      expect(result.type).toBe(CeremonyMomentStep);
      expect(DeathNoticeAnnouncementStep).not.toHaveBeenCalled();
      expect(DeathNoticePrecisionsStep).not.toHaveBeenCalled();
      expect(DeathNoticePreviewStep).not.toHaveBeenCalled();
    });

    it("no: notice content already written is handed on untouched — never cleared by the route", async () => {
      const deathNotice = {
        announcementText: "Elle s'en est allée paisiblement.",
        precisions: { generalLocation: null, familyMessage: null, thought: null, quote: null, other: null },
      };
      const version = draft({ ...HERO_DONE, A00: { status: "completed", answer: "no" } }, { deathNotice });
      resumeWith(CONFIGURED_MEMORIAL, version);

      const result = await callPage();

      expect(result.type).toBe(CeremonyMomentStep);
      expect((result.props.content as { deathNotice: unknown }).deathNotice).toEqual(deathNotice);
      expect(saveDraftAction).not.toHaveBeenCalled();
    });

    it("a draft that already validated its announcement before A00 existed is never asked", async () => {
      resumeWith(CONFIGURED_MEMORIAL, draft({ T04: { status: "skipped" }, A01: { status: "completed" } }));

      const result = await callPage();

      expect(result.type).toBe(HeroPhraseStep);
      expect(AnnouncementChoiceStep).not.toHaveBeenCalled();
    });
  });

  describe("Mission 039 — A01 (l'annonce) and A02 (précisions facultatives)", () => {
    /** PAGE A through PAGE E all genuinely done, ANNOUNCEMENT context —
     * A01/A02's own normal starting point. */
    const DRAFT_WITH_T08_DONE_NO_DEATH_NOTICE: MemorialVersion = {
      content: {
        hero: {
          displayName: "Jean Dupont",
          birth: null,
          death: null,
          shortPhrase: null,
          photo: {
            mediaId: "cccccccc-cccc-4ccc-8ccc-000000000001",
            crop: { focalX: 0.5, focalY: 0.5, zoom: 1 },
          },
        },
        guidedFlow: {
          T04: { status: "skipped" },
          // A00: the family chose to prepare a death notice.
          A00: { status: "completed", answer: "yes" },
          T05: { status: "skipped" },
          T06: { status: "completed" },
          T07: { status: "completed" },
          T08: { status: "completed" },
        },
      } as MemorialVersion["content"],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    /** Same as above, plus A01 already completed with a real text —
     * A02's own normal starting point. */
    const DRAFT_WITH_A01_DONE: MemorialVersion = {
      content: {
        ...DRAFT_WITH_T08_DONE_NO_DEATH_NOTICE.content,
        deathNotice: {
          announcementText: "Elle s'en est allée paisiblement.",
          precisions: { generalLocation: null, familyMessage: null, thought: null, quote: null, other: null },
        },
        guidedFlow: {
          ...(DRAFT_WITH_T08_DONE_NO_DEATH_NOTICE.content as { guidedFlow: object }).guidedFlow,
          A01: { status: "completed" },
        },
      } as MemorialVersion["content"],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    it("renders DeathNoticeAnnouncementStep (A01) once T08 is done, for the announcement context", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL, // editorialContext: "announcement"
        draft: DRAFT_WITH_T08_DONE_NO_DEATH_NOTICE,
      });

      const result = await callPage();

      expect(result.type).toBe(DeathNoticeAnnouncementStep);
      expect(DeathNoticePrecisionsStep).not.toHaveBeenCalled();
      expect(BuilderShell).not.toHaveBeenCalled();
    });

    it("wires DeathNoticeAnnouncementStep's persist to saveDraftAction, bound to the AUTHORIZED memorialId", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: "authorized-id",
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL,
        draft: DRAFT_WITH_T08_DONE_NO_DEATH_NOTICE,
      });

      const result = await callPage("claimed-id");

      expect(result.props.content).toBe(DRAFT_WITH_T08_DONE_NO_DEATH_NOTICE.content);
      expect(result.props.language).toBe("fr");
      expect(result.props).not.toHaveProperty("editorialContext");

      const newContent = { deathNotice: { announcementText: "Texte", precisions: {} } };
      await result.props.persist(newContent);
      expect(saveDraftAction).toHaveBeenCalledWith("authorized-id", newContent);
    });

    it.each([
      ["no", { status: "completed", answer: "no" }],
      ["later", { status: "skipped", answer: "later" }],
    ] as const)("B02-L2 — A00 = %s: A01/A02 never appear, past T08 the route goes on to the ceremony (A04)", async (_answer, record) => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: withA00(DRAFT_WITH_T08_DONE_NO_DEATH_NOTICE, record),
      });

      const result = await callPage();

      expect(DeathNoticeAnnouncementStep).not.toHaveBeenCalled();
      expect(DeathNoticePrecisionsStep).not.toHaveBeenCalled();
      expect(result.type).toBe(CeremonyMomentStep);
    });

    it("renders DeathNoticePrecisionsStep (A02) once A01 is done, never before", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL,
        draft: DRAFT_WITH_A01_DONE,
      });

      const result = await callPage();

      expect(result.type).toBe(DeathNoticePrecisionsStep);
      expect(BuilderShell).not.toHaveBeenCalled();
    });

    it("wires DeathNoticePrecisionsStep's persist to saveDraftAction, bound to the AUTHORIZED memorialId", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: "authorized-id",
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL,
        draft: DRAFT_WITH_A01_DONE,
      });

      const result = await callPage("claimed-id");

      expect(result.props.content).toBe(DRAFT_WITH_A01_DONE.content);
      expect(result.props).not.toHaveProperty("editorialContext");

      const newContent = { deathNotice: { announcementText: "Texte", precisions: {} } };
      await result.props.persist(newContent);
      expect(saveDraftAction).toHaveBeenCalledWith("authorized-id", newContent);
    });

    it("renders DeathNoticePreviewStep (A03) once A02 is resolved, never BuilderShell yet", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL, // has a real slug
        draft: {
          content: {
            ...REAL_DRAFT_CONTENT_BASE,
            guidedFlow: REAL_DRAFT_CONTENT_BASE.guidedFlow, // A01 completed, A02 skipped, no A03 yet
          } as MemorialVersion["content"],
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      });

      const result = await callPage();

      expect(result.type).toBe(DeathNoticePreviewStep);
      expect(DeathNoticeAnnouncementStep).not.toHaveBeenCalled();
      expect(DeathNoticePrecisionsStep).not.toHaveBeenCalled();
      expect(BuilderShell).not.toHaveBeenCalled();
    });
  });

  describe("Mission 039B — A03 (aperçu de l'avis de décès)", () => {
    it("wires DeathNoticePreviewStep's props (skin, skinVariant, editorialContext, content) and persist, bound to the AUTHORIZED memorialId", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: "authorized-id",
      });
      const draftWithoutA03 = {
        content: { ...REAL_DRAFT_CONTENT_BASE, guidedFlow: REAL_DRAFT_CONTENT_BASE.guidedFlow } as MemorialVersion["content"],
        updatedAt: "2026-01-01T00:00:00.000Z",
      };
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL, // skin: "intemporel", skinVariant: "light"
        draft: draftWithoutA03,
      });

      const result = await callPage("claimed-id");

      expect(result.type).toBe(DeathNoticePreviewStep);
      expect(result.props.content).toBe(draftWithoutA03.content);
      expect(result.props).not.toHaveProperty("editorialContext");
      expect(result.props.skin).toBe("intemporel");
      expect(result.props.skinVariant).toBe("light");

      const newContent = { guidedFlow: {} };
      await result.props.persist(newContent);
      expect(saveDraftAction).toHaveBeenCalledWith("authorized-id", newContent);
    });

    it("rests on the Guided Flow pause (never BuilderShell) once A03 is genuinely verified (its own fingerprint matches) and the memorial is otherwise fully configured", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL, // has a real slug
        draft: REAL_DRAFT, // A01 completed, A02 skipped, A03 verified
      });

      const result = await callPage();

      expect(result.type).toBe(GuidedFlowPause);
      expect(BuilderShell).not.toHaveBeenCalled();
      expect(DeathNoticeAnnouncementStep).not.toHaveBeenCalled();
      expect(DeathNoticePrecisionsStep).not.toHaveBeenCalled();
      expect(DeathNoticePreviewStep).not.toHaveBeenCalled();
    });

    it("a changed displayName since A03 was verified invalidates it — DeathNoticePreviewStep shows again, never BuilderShell", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      const staleContent = {
        ...REAL_DRAFT.content,
        hero: { ...(REAL_DRAFT.content as { hero: object }).hero, displayName: "Un nom différent" },
      };
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL,
        draft: { content: staleContent as MemorialVersion["content"], updatedAt: "2026-01-01T00:00:00.000Z" },
      });

      const result = await callPage();

      expect(result.type).toBe(DeathNoticePreviewStep);
      expect(BuilderShell).not.toHaveBeenCalled();
    });

    it("A03 never appears for the remembrance context — falls through past T08 to the same notice", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED, // remembrance, slug still null
        draft: REAL_DRAFT,
      });

      const result = await callPage();

      expect(DeathNoticePreviewStep).not.toHaveBeenCalled();
      expect(result.type).toBe(GuidedFlowPause);
    });
  });

  describe("Mission 040 — A04 (moment prévu ?) and A05-A08 (informations cérémonie)", () => {
    /** PAGE A through A03 all genuinely done, ANNOUNCEMENT context, A04
     * NOT yet answered — A04's own normal starting point. A09 and the
     * combined A10/A11/A12 sheet are also stripped out here
     * (REAL_DRAFT_CONTENT_BASE carries them resolved, Mission 042/044): a
     * fixture representing "before A04" must never already carry a
     * resolved A09/A10/A11/A12, which in the real flow can only be
     * reached AFTER A04. */
    const GUIDED_FLOW_WITHOUT_A04: Record<string, unknown> = {
      ...(REAL_DRAFT.content as { guidedFlow: Record<string, unknown> }).guidedFlow,
    };
    delete GUIDED_FLOW_WITHOUT_A04.A04;
    delete GUIDED_FLOW_WITHOUT_A04.A09;
    delete GUIDED_FLOW_WITHOUT_A04.A10;
    delete GUIDED_FLOW_WITHOUT_A04.A11;
    delete GUIDED_FLOW_WITHOUT_A04.A12;
    const DRAFT_WITH_A03_DONE_NO_A04: MemorialVersion = {
      content: {
        ...REAL_DRAFT.content,
        guidedFlow: GUIDED_FLOW_WITHOUT_A04,
      } as MemorialVersion["content"],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    /** Same as above, plus A04 answered "yes" — A05's own normal
     * starting point. */
    function draftWithA04Yes(extraGuidedFlow: Record<string, unknown> = {}): MemorialVersion {
      return {
        content: {
          ...DRAFT_WITH_A03_DONE_NO_A04.content,
          guidedFlow: {
            ...(DRAFT_WITH_A03_DONE_NO_A04.content as { guidedFlow: object }).guidedFlow,
            A04: { status: "completed", answer: "yes" },
            ...extraGuidedFlow,
          },
        } as MemorialVersion["content"],
        updatedAt: "2026-01-01T00:00:00.000Z",
      };
    }

    it("renders CeremonyMomentStep (A04) once A03 is done, for the announcement context", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL, // editorialContext: "announcement"
        draft: DRAFT_WITH_A03_DONE_NO_A04,
      });

      const result = await callPage();

      expect(result.type).toBe(CeremonyMomentStep);
      expect(CeremonyDateTimeStep).not.toHaveBeenCalled();
      expect(BuilderShell).not.toHaveBeenCalled();
    });

    it("wires CeremonyMomentStep's persist to saveDraftAction, bound to the AUTHORIZED memorialId", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: "authorized-id",
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL,
        draft: DRAFT_WITH_A03_DONE_NO_A04,
      });

      const result = await callPage("claimed-id");

      expect(result.props.content).toBe(DRAFT_WITH_A03_DONE_NO_A04.content);
      expect(result.props).not.toHaveProperty("editorialContext");

      const newContent = { guidedFlow: {} };
      await result.props.persist(newContent);
      expect(saveDraftAction).toHaveBeenCalledWith("authorized-id", newContent);
    });

    it("B02-L2 — the ceremony is independent: A04 is asked with A00 = no, notice data already written left untouched", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      const draftNo = withA00(DRAFT_WITH_A03_DONE_NO_A04, A00_NO);
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED, // historical "remembrance", slug still null
        draft: draftNo,
      });

      const result = await callPage();

      expect(result.type).toBe(CeremonyMomentStep);
      expect((result.props.content as { deathNotice: unknown }).deathNotice).toEqual(
        (DRAFT_WITH_A03_DONE_NO_A04.content as { deathNotice: unknown }).deathNotice,
      );
    });

    it("A04 = no never opens A05-A08 — falls straight through to the Guided Flow pause", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL,
        draft: REAL_DRAFT, // A04 = "no" (REAL_DRAFT_CONTENT_BASE)
      });

      const result = await callPage();

      expect(CeremonyMomentStep).not.toHaveBeenCalled();
      expect(CeremonyDateTimeStep).not.toHaveBeenCalled();
      expect(result.type).toBe(GuidedFlowPause);
      expect(BuilderShell).not.toHaveBeenCalled();
    });

    it("renders CeremonyDateTimeStep (A05) once A04 = yes, never before", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL,
        draft: draftWithA04Yes(),
      });

      const result = await callPage();

      expect(result.type).toBe(CeremonyDateTimeStep);
      expect(CeremonyMomentStep).not.toHaveBeenCalled();
      expect(BuilderShell).not.toHaveBeenCalled();
    });

    it("renders CeremonyVenueStep (A06) once A05 is resolved", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL,
        draft: draftWithA04Yes({ A05: { status: "skipped" } }),
      });

      const result = await callPage();

      expect(result.type).toBe(CeremonyVenueStep);
      expect(CeremonyDateTimeStep).not.toHaveBeenCalled();
      expect(BuilderShell).not.toHaveBeenCalled();
    });

    it("renders CeremonyAddressStep (A07) once A06 is resolved", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL,
        draft: draftWithA04Yes({ A05: { status: "skipped" }, A06: { status: "skipped" } }),
      });

      const result = await callPage();

      expect(result.type).toBe(CeremonyAddressStep);
      expect(CeremonyVenueStep).not.toHaveBeenCalled();
      expect(BuilderShell).not.toHaveBeenCalled();
    });

    it("renders CeremonyProgrammeStep (A14) once A07 is resolved", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL,
        draft: draftWithA04Yes({
          A05: { status: "skipped" },
          A06: { status: "skipped" },
          A07: { status: "skipped" },
        }),
      });

      const result = await callPage();

      expect(result.type).toBe(CeremonyProgrammeStep);
      expect(CeremonyAddressStep).not.toHaveBeenCalled();
      expect(BuilderShell).not.toHaveBeenCalled();
    });

    it("renders CeremonyNoteStep (A08) once A14 is resolved", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({ status: "granted", ownerId: "owner-a", memorialId: MEMORIAL_ID });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL,
        draft: draftWithA04Yes({
          A05: { status: "skipped" }, A06: { status: "skipped" }, A07: { status: "skipped" }, A14: { status: "skipped" },
        }),
      });

      const result = await callPage();
      expect(result.type).toBe(CeremonyNoteStep);
      expect(CeremonyProgrammeStep).not.toHaveBeenCalled();
    });

    it("renders TraditionsStep (A09), not BuilderShell, once A04-A08 are all resolved — Mission 042/043 sit right after this block", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL, // has a real slug
        draft: draftWithA04Yes({
          A05: { status: "skipped" },
          A06: { status: "skipped" },
          A07: { status: "skipped" },
          A14: { status: "skipped" },
          A08: { status: "completed" },
        }),
      });

      const result = await callPage();

      expect(CeremonyMomentStep).not.toHaveBeenCalled();
      expect(CeremonyDateTimeStep).not.toHaveBeenCalled();
      expect(CeremonyVenueStep).not.toHaveBeenCalled();
      expect(CeremonyAddressStep).not.toHaveBeenCalled();
      expect(CeremonyNoteStep).not.toHaveBeenCalled();
      expect(result.type).toBe(TraditionsStep);
      expect(result.type).not.toBe(BuilderShell);
    });

    // Mission 042 — nested here (not a sibling describe) so these tests
    // can reuse Mission 040's own `draftWithA04Yes`/
    // `DRAFT_WITH_A03_DONE_NO_A04` fixtures rather than redeclaring them.
    describe("Mission 042 — A09 (Traditions & repères)", () => {
    it("does not render TraditionsStep before the Ceremony block is resolved (A04 = yes, A05-A08 still pending)", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL,
        draft: draftWithA04Yes(),
      });

      const result = await callPage();

      expect(result.type).not.toBe(TraditionsStep);
      expect(result.type).toBe(CeremonyDateTimeStep);
    });

    it("renders TraditionsStep immediately after A04 = no — A05-A08 stay non-applicable", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      // A04 = "no" explicitly for this test's own draft, mirroring
      // Mission 040's own `REAL_DRAFT` fixture ("A04 = no (...)").
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL,
        draft: {
          content: {
            ...DRAFT_WITH_A03_DONE_NO_A04.content,
            guidedFlow: {
              ...(DRAFT_WITH_A03_DONE_NO_A04.content as { guidedFlow: object }).guidedFlow,
              A04: { status: "completed", answer: "no" },
            },
          } as MemorialVersion["content"],
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      });

      const result = await callPage();

      expect(result.type).toBe(TraditionsStep);
    });

    it("renders TraditionsStep immediately after A04 = undecided", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL,
        draft: {
          content: {
            ...DRAFT_WITH_A03_DONE_NO_A04.content,
            guidedFlow: {
              ...(DRAFT_WITH_A03_DONE_NO_A04.content as { guidedFlow: object }).guidedFlow,
              A04: { status: "completed", answer: "undecided" },
            },
          } as MemorialVersion["content"],
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      });

      const result = await callPage();

      expect(result.type).toBe(TraditionsStep);
    });

    it("renders TraditionsStep once A08 is resolved (A04 = yes path)", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL,
        draft: draftWithA04Yes({
          A05: { status: "skipped" },
          A06: { status: "skipped" },
          A07: { status: "skipped" },
          A14: { status: "skipped" },
          A08: { status: "skipped" },
        }),
      });

      const result = await callPage();

      expect(result.type).toBe(TraditionsStep);
    });

    it.each([
      ["no", { status: "completed", answer: "no" }],
      ["later", { status: "skipped", answer: "later" }],
    ] as const)("Chef 03 / O03 — A00 = %s: after the ceremony, A09 is shown (Traditions independent of A00)", async (_label, a00) => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      const base = withA00(DRAFT_WITH_A03_DONE_NO_A04, a00);
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: {
          ...base,
          content: {
            ...base.content,
            guidedFlow: { ...(base.content as { guidedFlow: object }).guidedFlow, A04: { status: "completed", answer: "no" } },
          } as MemorialVersion["content"],
        },
      });

      const result = await callPage();

      expect(result.type).toBe(TraditionsStep);
      expect(PersonSheetStep).not.toHaveBeenCalled();
    });

    it("Chef 03 / O03 — a pre-O03 draft (A00 = no) that already started its sheet is never sent back to A09", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      const base = withA00(DRAFT_WITH_A03_DONE_NO_A04, A00_NO);
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
        draft: {
          ...base,
          content: {
            ...base.content,
            personWords: { text: "Un texte fictif déjà commencé." },
            guidedFlow: { ...(base.content as { guidedFlow: object }).guidedFlow, A04: { status: "completed", answer: "no" } },
          } as MemorialVersion["content"],
        },
      });

      const result = await callPage();

      expect(TraditionsStep).not.toHaveBeenCalled();
      expect(result.type).toBe(PersonSheetStep);
    });

    it("wires TraditionsStep's persist and skin, bound to the AUTHORIZED memorialId", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: "authorized-id",
      });
      const draft = {
        content: {
          ...DRAFT_WITH_A03_DONE_NO_A04.content,
          guidedFlow: {
            ...(DRAFT_WITH_A03_DONE_NO_A04.content as { guidedFlow: object }).guidedFlow,
            A04: { status: "completed", answer: "no" },
          },
        } as MemorialVersion["content"],
        updatedAt: "2026-01-01T00:00:00.000Z",
      };
      resumeBuilderSession.mockResolvedValue({ status: "resumable", memorial: CONFIGURED_MEMORIAL, draft });

      const result = await callPage("claimed-id");

      expect(result.type).toBe(TraditionsStep);
      expect(result.props.skin).toBe(CONFIGURED_MEMORIAL.skin);

      const newContent = { guidedFlow: {} };
      await result.props.persist(newContent);
      expect(saveDraftAction).toHaveBeenCalledWith("authorized-id", newContent);
    });

    it("renders PersonSheetStep (A10+A11+A12), not BuilderShell, once A09 is resolved too — Mission 044 sits right after this block", async () => {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({
        status: "granted",
        ownerId: "owner-a",
        memorialId: MEMORIAL_ID,
      });
      resumeBuilderSession.mockResolvedValue({
        status: "resumable",
        memorial: CONFIGURED_MEMORIAL,
        draft: draftWithA04Yes({
          A05: { status: "skipped" },
          A06: { status: "skipped" },
          A07: { status: "skipped" },
          A14: { status: "skipped" },
          A08: { status: "completed" },
          A09: { status: "skipped" },
        }),
      });

      const result = await callPage();

      expect(result.type).toBe(PersonSheetStep);
      expect(result.type).not.toBe(BuilderShell);
    });

    // Mission 044 — nested here (not a sibling describe) for the same
    // reason Mission 042 is nested above: reuses Mission 040's own
    // `draftWithA04Yes`/`DRAFT_WITH_A03_DONE_NO_A04` fixtures rather than
    // redeclaring them. Replaces Mission 043's own "A10-only screen"
    // describe block — QG Produit/UX decision merged A10/A11/A12 into
    // one screen (see lib/builder/guided-flow/person-sheet-step.ts).
    describe("Mission 044 — the combined A10+A11+A12 sheet (Quelques mots sur la personne)", () => {
      it("does not render PersonSheetStep before A09 is resolved", async () => {
        getHeritageActor.mockResolvedValue(OWNER_ACTOR);
        authorizeMemorialForRequest.mockResolvedValue({
          status: "granted",
          ownerId: "owner-a",
          memorialId: MEMORIAL_ID,
        });
        resumeBuilderSession.mockResolvedValue({
          status: "resumable",
          memorial: CONFIGURED_MEMORIAL,
          draft: draftWithA04Yes({
            A05: { status: "skipped" },
            A06: { status: "skipped" },
            A07: { status: "skipped" },
            A14: { status: "skipped" },
            A08: { status: "completed" },
          }),
        });

        const result = await callPage();

        expect(result.type).not.toBe(PersonSheetStep);
        expect(result.type).toBe(TraditionsStep);
      });

      it("renders PersonSheetStep immediately after A09 is skipped (A04 = no route)", async () => {
        getHeritageActor.mockResolvedValue(OWNER_ACTOR);
        authorizeMemorialForRequest.mockResolvedValue({
          status: "granted",
          ownerId: "owner-a",
          memorialId: MEMORIAL_ID,
        });
        resumeBuilderSession.mockResolvedValue({
          status: "resumable",
          memorial: CONFIGURED_MEMORIAL,
          draft: {
            content: {
              ...DRAFT_WITH_A03_DONE_NO_A04.content,
              guidedFlow: {
                ...(DRAFT_WITH_A03_DONE_NO_A04.content as { guidedFlow: object }).guidedFlow,
                A04: { status: "completed", answer: "no" },
                A09: { status: "skipped" },
              },
            } as MemorialVersion["content"],
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        });

        const result = await callPage();

        expect(result.type).toBe(PersonSheetStep);
      });

      it("B02-L2 — the combined sheet is never reached before the ceremony question, whatever A00 answered", async () => {
        getHeritageActor.mockResolvedValue(OWNER_ACTOR);
        authorizeMemorialForRequest.mockResolvedValue({
          status: "granted",
          ownerId: "owner-a",
          memorialId: MEMORIAL_ID,
        });
        resumeBuilderSession.mockResolvedValue({
          status: "resumable",
          memorial: LANGUAGE_AND_CONTEXT_CHOSEN_BUT_OTHERWISE_UNCONFIGURED,
          draft: withA00(DRAFT_WITH_A03_DONE_NO_A04, A00_NO),
        });

        const result = await callPage();

        expect(result.type).not.toBe(PersonSheetStep);
        expect(result.type).toBe(CeremonyMomentStep);
      });

      it("wires PersonSheetStep's persist, bound to the AUTHORIZED memorialId — no skin prop (the sheet narrows nothing)", async () => {
        getHeritageActor.mockResolvedValue(OWNER_ACTOR);
        authorizeMemorialForRequest.mockResolvedValue({
          status: "granted",
          ownerId: "owner-a",
          memorialId: "authorized-id",
        });
        const draft = {
          content: {
            ...DRAFT_WITH_A03_DONE_NO_A04.content,
            guidedFlow: {
              ...(DRAFT_WITH_A03_DONE_NO_A04.content as { guidedFlow: object }).guidedFlow,
              A04: { status: "completed", answer: "no" },
              A09: { status: "skipped" },
            },
          } as MemorialVersion["content"],
          updatedAt: "2026-01-01T00:00:00.000Z",
        };
        resumeBuilderSession.mockResolvedValue({ status: "resumable", memorial: CONFIGURED_MEMORIAL, draft });

        const result = await callPage("claimed-id");

        expect(result.type).toBe(PersonSheetStep);
        expect(result.props.skin).toBeUndefined();

        const newContent = { guidedFlow: {} };
        await result.props.persist(newContent);
        expect(saveDraftAction).toHaveBeenCalledWith("authorized-id", newContent);
      });

      it("still renders PersonSheetStep, never BuilderShell, when only A10 is resolved — A11/A12 still pending", async () => {
        getHeritageActor.mockResolvedValue(OWNER_ACTOR);
        authorizeMemorialForRequest.mockResolvedValue({
          status: "granted",
          ownerId: "owner-a",
          memorialId: MEMORIAL_ID,
        });
        resumeBuilderSession.mockResolvedValue({
          status: "resumable",
          memorial: CONFIGURED_MEMORIAL,
          draft: draftWithA04Yes({
            A05: { status: "skipped" },
            A06: { status: "skipped" },
            A07: { status: "skipped" },
            A14: { status: "skipped" },
            A08: { status: "completed" },
            A09: { status: "skipped" },
            A10: { status: "skipped" },
          }),
        });

        const result = await callPage();

        // The real Continue/Skip click always resolves A10/A11/A12
        // together (see person-sheet-step.test.ts) — this proves the
        // PAGE gate itself does not treat a partial resolution as done,
        // defensively, even though that state is not reachable through
        // the real UI.
        expect(result.type).toBe(PersonSheetStep);
        expect(result.type).not.toBe(BuilderShell);
      });

      it("rests on the Guided Flow pause (never BuilderShell) once the whole sheet is resolved too, everything else already resolved", async () => {
        getHeritageActor.mockResolvedValue(OWNER_ACTOR);
        authorizeMemorialForRequest.mockResolvedValue({
          status: "granted",
          ownerId: "owner-a",
          memorialId: MEMORIAL_ID,
        });
        resumeBuilderSession.mockResolvedValue({
          status: "resumable",
          memorial: CONFIGURED_MEMORIAL,
          draft: draftWithA04Yes({
            A05: { status: "skipped" },
            A06: { status: "skipped" },
            A07: { status: "skipped" },
            A14: { status: "skipped" },
            A08: { status: "completed" },
            A09: { status: "skipped" },
            A10: { status: "skipped" },
            A11: { status: "skipped" },
            A12: { status: "skipped" },
          }),
        });

        const result = await callPage();

        expect(result.type).toBe(GuidedFlowPause);
      expect(BuilderShell).not.toHaveBeenCalled();
      });

      it("Builder continuity — past A12 with no slug yet, lands on the Guided Flow pause: no dead end, no BuilderShell, progress complete", async () => {
        getHeritageActor.mockResolvedValue(OWNER_ACTOR);
        authorizeMemorialForRequest.mockResolvedValue({
          status: "granted",
          ownerId: "owner-a",
          memorialId: MEMORIAL_ID,
        });
        // Exactly the real post-A12 state: language + editorial context
        // chosen, every built step resolved, and `slug` still NULL — no
        // screen generates one (publication does, later).
        resumeBuilderSession.mockResolvedValue({
          status: "resumable",
          memorial: { ...CONFIGURED_MEMORIAL, slug: null },
          draft: draftWithA04Yes({
            A05: { status: "skipped" },
            A06: { status: "skipped" },
            A07: { status: "skipped" },
            A14: { status: "skipped" },
            A08: { status: "completed" },
            A09: { status: "skipped" },
            A10: { status: "completed" },
            A11: { status: "skipped" },
            A12: { status: "completed" },
          }),
        });

        const result = await callPage();

        expect(result.type).toBe(GuidedFlowPause);
        expect(result.type).not.toBe(PersonSheetStep);
        expect(BuilderShell).not.toHaveBeenCalled();
        expect(result.props.language).toBe("fr");
        // UX-A — only screens that exist and apply count: all are treated.
        expect(result.props.progress).toBe(1);
        expect(JSON.stringify(result)).not.toContain("doit encore être configuré");
      });

      describe("A13 — the Gallery (Vos souvenirs en images)", () => {
        const sheetResolved = (extra: Record<string, unknown> = {}) =>
          draftWithA04Yes({
            A05: { status: "skipped" },
            A06: { status: "skipped" },
            A07: { status: "skipped" },
            A14: { status: "skipped" },
            A08: { status: "completed" },
            A09: { status: "skipped" },
            A10: { status: "skipped" },
            A11: { status: "skipped" },
            A12: { status: "skipped" },
            A13: undefined,
            ...extra,
          });
        const withoutA13 = (draft: MemorialVersion): MemorialVersion => {
          const guidedFlow = { ...(draft.content as { guidedFlow: Record<string, unknown> }).guidedFlow };
          delete guidedFlow.A13;
          return { ...draft, content: { ...draft.content, guidedFlow } as MemorialVersion["content"] };
        };
        function granted(draft: MemorialVersion, memorial = CONFIGURED_MEMORIAL) {
          getHeritageActor.mockResolvedValue(OWNER_ACTOR);
          authorizeMemorialForRequest.mockResolvedValue({ status: "granted", ownerId: "owner-a", memorialId: MEMORIAL_ID });
          resumeBuilderSession.mockResolvedValue({ status: "resumable", memorial, draft });
        }

        describe("VID-06 — A16 « Vos souvenirs en vidéo », right after A15", () => {
          // La base de ces brouillons a déjà traité A15 et A16 : chaque test pose explicitement les deux.
          const afterA15 = (extra: Record<string, unknown> = {}) => sheetResolved({ A13: { status: "skipped" }, A15: { status: "skipped" }, A16: undefined, ...extra });
          const beforeA15 = () => sheetResolved({ A13: { status: "skipped" }, A15: undefined, A16: undefined, A17: undefined });

          it("renders VideoStep once A15 is resolved, with the save bound to the AUTHORIZED id — and no other server action", async () => {
            granted(afterA15(), { ...CONFIGURED_MEMORIAL, slug: null });
            const result = await callPage();
            expect(result.type).toBe(VideoStep);
            // 13-B.13 — plus the stored identity, for the step's own preview.
            expect(Object.keys(result.props).sort()).toEqual(["artisticUniverse", "content", "hosting", "language", "persist", "skin"]);
            expect(result.props.skin).toBe(CONFIGURED_MEMORIAL.skin);
            expect(result.props.artisticUniverse).toBeNull();
            await result.props.persist({ guidedFlow: {} }, 2);
            expect(saveDraftAction).toHaveBeenLastCalledWith(MEMORIAL_ID, { guidedFlow: {} }, 2);
          });

          it("VID-07 — the four hosting actions are bound to the AUTHORIZED id, never to a value from the browser", async () => {
            granted(afterA15(), { ...CONFIGURED_MEMORIAL, slug: null });
            const { hosting } = (await callPage()).props as { hosting: Record<"load" | "request" | "cancel" | "remove", (...args: unknown[]) => Promise<unknown>> };
            expect(Object.keys(hosting).sort()).toEqual(["cancel", "load", "remove", "request"]);
            await hosting.load();
            await hosting.request("v-1", 12);
            await hosting.cancel("22222222-2222-4222-8222-222222222222");
            await hosting.remove("v-1");
            expect(videoActions.loadVideoHostingAction).toHaveBeenLastCalledWith(MEMORIAL_ID);
            expect(videoActions.requestVideoUploadAction).toHaveBeenLastCalledWith(MEMORIAL_ID, "v-1", 12);
            expect(videoActions.cancelVideoUploadAction).toHaveBeenLastCalledWith(MEMORIAL_ID, "22222222-2222-4222-8222-222222222222");
            expect(videoActions.removeHostedVideoAction).toHaveBeenLastCalledWith(MEMORIAL_ID, "v-1");
          });

          it("never before A15, and never again once A16 is resolved (completed or skipped)", async () => {
            granted(beforeA15(), { ...CONFIGURED_MEMORIAL, slug: null });
            expect((await callPage()).type).toBe(ContributionsStep);
            for (const status of ["completed", "skipped"]) {
              granted(afterA15({ A16: { status } }), { ...CONFIGURED_MEMORIAL, slug: null });
              expect((await callPage()).type).toBe(GuidedFlowPause);
            }
          });

          it("« Mon parcours » reopens A16 (?etape=video) once resolved, with the stored videos — never before it is reached", async () => {
            const stored = afterA15({ A16: { status: "completed" } });
            const videos = { items: [{ id: "v-1", title: "Son anniversaire", durationSeconds: 268 }] };
            granted({ ...stored, content: { ...stored.content, video: videos } as MemorialVersion["content"] }, { ...CONFIGURED_MEMORIAL, slug: null });
            const reopened = await callPage(MEMORIAL_ID, { etape: "video" });
            expect(reopened.type).toBe(VideoStep);
            expect((reopened.props.content as { video: unknown }).video).toEqual(videos);
            granted(beforeA15(), { ...CONFIGURED_MEMORIAL, slug: null });
            expect((await callPage(MEMORIAL_ID, { etape: "video" })).type).toBe(ContributionsStep);
          });
        });

        describe("M7 — A15 « Contributions des proches », right after A13", () => {
          const withoutA15 = (draft: MemorialVersion): MemorialVersion => {
            const guidedFlow = { ...(draft.content as { guidedFlow: Record<string, unknown> }).guidedFlow };
            delete guidedFlow.A15;
            return { ...draft, content: { ...draft.content, guidedFlow } as MemorialVersion["content"] };
          };

          it("renders ContributionsStep once A13 is resolved, with the memorial's ambiance and the save bound to the AUTHORIZED id", async () => {
            granted(withoutA15(sheetResolved({ A13: { status: "skipped" } })), { ...CONFIGURED_MEMORIAL, skinVariant: "dark", slug: null });
            const result = await callPage();
            expect(result.type).toBe(ContributionsStep);
            expect(result.props.skinVariant).toBe("dark");
            await result.props.persist({ guidedFlow: {} }, 1);
            expect(saveDraftAction).toHaveBeenLastCalledWith(MEMORIAL_ID, { guidedFlow: {} }, 1);
            // M8-E3 (O9) : l'application immédiate est liée au MÊME id autorisé.
            await result.props.applyCategoriesNow({ condolences: true, stories: false, photos: true }, 4);
            expect(updateContributionCategories).toHaveBeenLastCalledWith(MEMORIAL_ID, { condolences: true, stories: false, photos: true }, 4);
          });

          it("« Mon parcours » reopens A15 (?etape=contributions) once resolved, showing the stored choices — never before it is reached", async () => {
            const stored = sheetResolved({ A13: { status: "skipped" }, A15: { status: "completed" } });
            const withChoices = { ...stored, content: { ...stored.content, contributions: { features: { condolences: true, stories: false, photos: false } } } as MemorialVersion["content"] };
            granted(withChoices, { ...CONFIGURED_MEMORIAL, slug: null });
            const reopened = await callPage(MEMORIAL_ID, { etape: "contributions" });
            expect(reopened.type).toBe(ContributionsStep);
            expect((reopened.props.content as { contributions: unknown }).contributions).toEqual({ features: { condolences: true, stories: false, photos: false } });
            granted(withoutA15(withoutA13(sheetResolved())));
            expect((await callPage(MEMORIAL_ID, { etape: "contributions" })).type).toBe(GalleryStep);
          });

          it("never before A13, and never again once A15 is resolved (completed or skipped)", async () => {
            granted(withoutA15(withoutA13(sheetResolved())));
            expect((await callPage()).type).toBe(GalleryStep);
            for (const status of ["completed", "skipped"]) {
              granted(sheetResolved({ A13: { status: "skipped" }, A15: { status }, A16: { status: "skipped" } }), { ...CONFIGURED_MEMORIAL, slug: null });
              expect((await callPage()).type).toBe(GuidedFlowPause);
            }
          });
        });

        it("renders GalleryStep right after the sheet is resolved, and never before", async () => {
          granted(withoutA13(sheetResolved()));
          expect((await callPage()).type).toBe(GalleryStep);

          granted(withoutA13(sheetResolved({ A12: undefined })));
          const before = await callPage();
          expect(before.type).toBe(PersonSheetStep);
          expect(GalleryStep).not.toHaveBeenCalled();
        });

        it("resolves the thumbnails server-side with the real actor, the AUTHORIZED id and the reconciled content, and wires the Gallery actions to that id", async () => {
          const draft = withoutA13(sheetResolved());
          granted(draft);
          resolveGalleryStepData.mockResolvedValueOnce({ status: "ready", thumbnails: { m1: "https://signed/m1" } });
          const result = await callPage();

          expect(resolveGalleryStepData).toHaveBeenCalledWith({ mediaEngine: { fake: "media-engine-deps" } }, OWNER_ACTOR, MEMORIAL_ID, draft.content);
          expect(result.props.thumbnails).toEqual({ m1: "https://signed/m1" });
          expect(result.props.content).toBe(draft.content);
          expect(result.props.language).toBe("fr");
          expect(result.props).not.toHaveProperty("editorialContext");

          result.props.persist("c");
          expect(saveDraftAction).toHaveBeenCalledWith(MEMORIAL_ID, "c");
          result.props.reserveUpload("image/jpeg");
          expect(reserveGalleryPhotoUploadAction).toHaveBeenCalledWith(MEMORIAL_ID, "image/jpeg");
          result.props.finalizeUpload("media-1");
          expect(finalizeGalleryPhotoUploadAction).toHaveBeenCalledWith(MEMORIAL_ID, "media-1");
          result.props.retirePhoto("media-2");
          expect(retireGalleryPhotoAction).toHaveBeenCalledWith(MEMORIAL_ID, "media-2");
          // The browser never passes a purpose: the reserve action takes a MIME type only.
          expect(reserveGalleryPhotoUploadAction.mock.calls[0]).toHaveLength(2);
        });

        it("keeps the Preview host around it, available exactly like the other post-T08 steps", async () => {
          granted(withoutA13(sheetResolved()));
          const raw = await callPageRaw();
          expect(raw.type).toBe(BuilderPreviewHost);
          expect(raw.props.children.type).toBe(GalleryStep);
          expect(raw.props.available).toBe(true);
        });

        it("a corrupted Gallery still renders the step (which shows its own notice), with no thumbnail", async () => {
          granted(withoutA13(sheetResolved()));
          resolveGalleryStepData.mockResolvedValueOnce({ status: "corrupted" });
          const result = await callPage();
          expect(result.type).toBe(GalleryStep);
          expect(result.props.thumbnails).toEqual({});
        });

        it("once A13 is resolved (completed or skipped), the route moves past it to the pause — A13 is never re-posed", async () => {
          for (const status of ["completed", "skipped"]) {
            GalleryStep.mockClear();
            granted(sheetResolved({ A13: { status } }), { ...CONFIGURED_MEMORIAL, slug: null });
            const result = await callPage();
            expect(result.type).toBe(GuidedFlowPause);
            expect(GalleryStep).not.toHaveBeenCalled();
          }
        });

        it("B02-L2 — renders GalleryStep whatever the historical editorial context, with or without a death notice", async () => {
          granted(withoutA13(REAL_DRAFT), { ...CONFIGURED_MEMORIAL, editorialContext: "remembrance", slug: null });
          expect((await callPage()).type).toBe(GalleryStep);

          granted(withA00(withoutA13(REAL_DRAFT), A00_NO), { ...CONFIGURED_MEMORIAL, editorialContext: null, slug: null });
          expect((await callPage()).type).toBe(GalleryStep);
        });
      });
    });
  });
  });

  describe("B03 — « Mon parcours » and revision (?etape=)", () => {
    const PAST_EVERYTHING: StoredMemorialConfig = { ...CONFIGURED_MEMORIAL, slug: null };

    function resumeWith(draft: MemorialVersion, memorial: StoredMemorialConfig = PAST_EVERYTHING, memorialId = MEMORIAL_ID) {
      getHeritageActor.mockResolvedValue(OWNER_ACTOR);
      authorizeMemorialForRequest.mockResolvedValue({ status: "granted", ownerId: "owner-a", memorialId });
      resumeBuilderSession.mockResolvedValue({ status: "resumable", memorial, draft });
    }

    /** REAL_DRAFT with some Guided Flow records removed (or set). */
    function variant(patch: Record<string, unknown>): MemorialVersion {
      const guidedFlow = { ...(REAL_DRAFT.content as { guidedFlow: Record<string, unknown> }).guidedFlow };
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) delete guidedFlow[key];
        else guidedFlow[key] = value;
      }
      return { ...REAL_DRAFT, content: { ...REAL_DRAFT.content, guidedFlow } as MemorialVersion["content"] };
    }

    const COMPONENT_FOR: Record<JourneyScreenId, unknown> = {
      identity: HeroIdentityStep,
      announcementChoice: AnnouncementChoiceStep,
      phrase: HeroPhraseStep,
      photo: HeroPhotoStep,
      crop: HeroCropStep,
      reveal: HeroRevealStep,
      announcementText: DeathNoticeAnnouncementStep,
      announcementDetails: DeathNoticePrecisionsStep,
      announcementPreview: DeathNoticePreviewStep,
      ceremonyMoment: CeremonyMomentStep,
      ceremonyDateTime: CeremonyDateTimeStep,
      ceremonyVenue: CeremonyVenueStep,
      ceremonyAddress: CeremonyAddressStep,
      ceremonyProgramme: CeremonyProgrammeStep,
      ceremonyNote: CeremonyNoteStep,
      traditions: TraditionsStep,
      personSheet: PersonSheetStep,
      gallery: GalleryStep,
      contributions: ContributionsStep,
      video: VideoStep,
      music: MusicStep,
    };

    it.each([
      ["complete legacy draft", {}],
      ["gallery pending", { A13: undefined }],
      ["sheet pending", { A10: undefined }],
      ["traditions pending", { A09: undefined }],
      ["ceremony pending", { A04: undefined, A09: undefined }],
      ["A00 = no, ceremony pending", { A00: { status: "completed", answer: "no" }, A04: undefined }],
      ["A00 = later, sheet next (A09 hidden)", { A00: { status: "skipped", answer: "later" }, A09: undefined, A10: undefined }],
      ["notice text pending", { A01: undefined, A00: { status: "completed", answer: "yes" } }],
      ["Hero reveal pending", { T08: undefined }],
      ["phrase pending", { T05: undefined }],
    ] as const)("the route shows exactly the journey's current screen (%s)", async (_label, patch) => {
      resolveHeroCropStepData.mockResolvedValue({ media: { id: "m" }, readUrl: "https://signed/x" });
      const draft = variant(patch as Record<string, unknown>);
      resumeWith(draft);
      const result = await callPage();
      const current = currentJourneyScreen(draft.content);
      expect(result.type).toBe(current === null ? GuidedFlowPause : COMPONENT_FOR[current]);
    });

    it("hands the host a journey computed from the screen's content, with the route's own path built from the AUTHORIZED id", async () => {
      resumeWith(variant({ A04: undefined, A09: undefined }), PAST_EVERYTHING, "authorized-id");
      const raw = await callPageRaw("claimed-id");
      expect(raw.props.journey.builderPath).toBe("/builder/authorized-id");
      expect(raw.props.journey.snapshot.current).toBe("ceremonyMoment");
      expect(raw.props.journey.snapshot.revising).toBeNull();
    });

    it("hands the host the persisted ambiance (« Ambiance : Claire / Sombre » in « Mon parcours »)", async () => {
      resumeWith(REAL_DRAFT, { ...PAST_EVERYTHING, skinVariant: "dark" });
      expect((await callPageRaw()).props.journey.skinVariant).toBe("dark");
      resumeWith(REAL_DRAFT, { ...PAST_EVERYTHING, skinVariant: "light" });
      expect((await callPageRaw()).props.journey.skinVariant).toBe("light");
    });

    it("13-L2-D/E — Épure open: the journey offers both collections, and the Preview compares with Épure", async () => {
      resumeWith(REAL_DRAFT, PAST_EVERYTHING);
      const raw = await callPageRaw();
      expect(raw.props.journey.collections).toEqual(["intemporel", "epure"]);
      expect(raw.props.comparisons.map((entry: { collection: string }) => entry.collection)).toEqual(["epure"]);
      expect(typeof raw.props.comparisons[0].load).toBe("function");
    });

    it("hands the host « Gérer les rubriques visibles »: rows from the composition and the save bound to the AUTHORIZED id", async () => {
      resumeWith(REAL_DRAFT, PAST_EVERYTHING, "authorized-id");
      const raw = await callPageRaw("claimed-id");
      const visibility = raw.props.journey.visibility;
      expect(visibility.sections.map((row: { sectionId: string }) => row.sectionId)).not.toContain("hero");
      expect(visibility.sections.every((row: { hidden: boolean }) => row.hidden === false)).toBe(true);
      expect(typeof visibility.save).toBe("function");
      expect(String(visibility.save.name)).toMatch(/saveSectionVisibilityAction/);
    });

    it("T01 and the Welcome carry no journey (nothing to show yet)", async () => {
      resumeWith(REAL_DRAFT, { ...PAST_EVERYTHING, language: null });
      expect((await callPageRaw()).props.journey ?? null).toBeNull();
      resumeWith({ content: {}, updatedAt: "2026-01-01T00:00:00.000Z" }, { ...PAST_EVERYTHING, editorialContext: null });
      expect((await callPageRaw()).props.journey ?? null).toBeNull();
    });

    it("the resting screen (all done) carries the journey too", async () => {
      resumeWith(REAL_DRAFT);
      const raw = await callPageRaw();
      expect(raw.props.children.type).toBe(GuidedFlowPause);
      expect(raw.props.journey.snapshot.current).toBeNull();
    });

    it("?etape=identity reopens PAGE A on a draft past every gate, freshly keyed, marked as a revision", async () => {
      resumeWith(REAL_DRAFT);
      const raw = await callPageRaw(MEMORIAL_ID, { etape: "identity" });
      const screen = raw.props.children;
      expect(screen.type).toBe(HeroIdentityStep);
      expect(screen.key).toBe("revision-identity");
      expect(screen.props.content).toEqual(REAL_DRAFT.content);
      expect(raw.props.journey.snapshot.revising).toBe("identity");
      expect(raw.props.journey.snapshot.reviewingSection).toBe("person");
    });

    it("?rubrique= reopens the validated rubrique list without changing the normal current screen", async () => {
      resumeWith(REAL_DRAFT);
      const raw = await callPageRaw(MEMORIAL_ID, { rubrique: "ceremony" });
      expect(raw.props.children.type).toBe(GuidedFlowPause);
      expect(raw.props.journey.snapshot.revising).toBeNull();
      expect(raw.props.journey.snapshot.reviewingSection).toBe("ceremony");
    });

    it("rejects a rubrique that does not match the requested step", async () => {
      resumeWith(REAL_DRAFT);
      const raw = await callPageRaw(MEMORIAL_ID, { etape: "identity", rubrique: "ceremony" });
      expect(raw.props.children.type).toBe(GuidedFlowPause);
      expect(raw.props.journey.snapshot.revising).toBeNull();
      expect(raw.props.journey.snapshot.reviewingSection).toBeNull();
    });

    it("ignores a rubrique with no accessible screen under the current server-side draft", async () => {
      resumeWith(variant({ A04: undefined, A09: undefined, A13: undefined }));
      const raw = await callPageRaw(MEMORIAL_ID, { rubrique: "gallery" });
      expect(raw.props.children.type).toBe(CeremonyMomentStep);
      expect(raw.props.journey.snapshot.reviewingSection).toBeNull();
    });

    it("?etape=announcementChoice reopens A00 on an old draft whose yes is derived (no A00 record)", async () => {
      resumeWith(REAL_DRAFT);
      const result = await callPage(MEMORIAL_ID, { etape: "announcementChoice" });
      expect(result.type).toBe(AnnouncementChoiceStep);
    });

    it.each([
      ["no", { status: "completed", answer: "no" }],
      ["later", { status: "skipped", answer: "later" }],
    ] as const)(
      "Chef 03 / O04 — A00 = %s: « Modifier mon choix » reopens A00 with the stored answer, back to the notice's block",
      async (_label, a00) => {
        const draft = variant({ A00: a00 });
        resumeWith(draft);
        const raw = await callPageRaw(MEMORIAL_ID, { etape: "announcementChoice", rubrique: "deathNotice" });
        expect(raw.props.children.type).toBe(AnnouncementChoiceStep);
        // The screen seeds itself from the stored answer: the very content it renders.
        expect((raw.props.children.props.content as { guidedFlow: { A00: unknown } }).guidedFlow.A00).toEqual(a00);
        expect(raw.props.journey.snapshot.revising).toBe("announcementChoice");
        expect(raw.props.journey.snapshot.reviewingSection).toBe("deathNotice");
        // Rendering writes nothing.
        expect(saveDraftAction).not.toHaveBeenCalled();
      },
    );

    it("Chef 03 / O04 — the alias is A00's only: another screen claimed under the notice's block is refused", async () => {
      resumeWith(variant({ A00: { status: "completed", answer: "no" } }));
      const raw = await callPageRaw(MEMORIAL_ID, { etape: "identity", rubrique: "deathNotice" });
      expect(raw.props.journey.snapshot.revising).toBeNull();
    });

    describe("UX-A — the common navigation engine on the route", () => {
      type Raw = Awaited<ReturnType<typeof callPageRaw>>;
      const snapshotOf = (raw: Raw) => raw.props.journey.snapshot;
      const queryOf = (claim: NavigationClaim) => Object.fromEntries(new URLSearchParams(serializeNavigation(claim)));

      it("a whole rubrique: screen after screen, then its list — a reload keeps the step, nothing written", async () => {
        resumeWith(REAL_DRAFT);
        const seen: string[] = [];
        let claim = openSection("ceremony");
        for (let i = 0; i < 20; i += 1) {
          const raw = await callPageRaw(MEMORIAL_ID, queryOf(claim));
          const { revising, navigation, reviewingSection } = snapshotOf(raw);
          if (revising === null) {
            expect(reviewingSection).toBe("ceremony");
            break;
          }
          seen.push(revising);
          expect(raw.props.children.type).toBe(COMPONENT_FOR[revising as JourneyScreenId]);
          const again = await callPageRaw(MEMORIAL_ID, queryOf(navigation.claim));
          expect(snapshotOf(again).revising).toBe(revising);
          claim = afterSave(navigation.claim);
        }
        expect(seen[0]).toBe("ceremonyMoment");
        expect(new Set(seen).size).toBe(seen.length);
        expect(saveDraftAction).not.toHaveBeenCalled();
      });

      it("?reprise=1 on a started tribute: the welcome, without writing anything", async () => {
        resumeWith(REAL_DRAFT);
        const raw = await callPageRaw(MEMORIAL_ID, { reprise: "1" });
        expect(raw.props.children.type).toBe(ResumeWelcome);
        expect(snapshotOf(raw).stage).toBe("finished");
        expect(hasUnpublishedChanges).not.toHaveBeenCalled();
        expect(saveDraftAction).not.toHaveBeenCalled();
      });

      it("UX-F — ?reprise=1 on a tribute nobody has started: its own address, so the first answer leads to the next question", async () => {
        resumeWith({ content: { welcome: { status: "completed" } }, updatedAt: "2026-01-01T00:00:00.000Z" } as unknown as MemorialVersion, { ...PAST_EVERYTHING, editorialContext: "announcement" });
        await expect(callPageRaw(MEMORIAL_ID, { reprise: "1" })).rejects.toThrow();
        expect(redirect).toHaveBeenLastCalledWith(`/builder/${MEMORIAL_ID}`);
        const first = await callPageRaw(MEMORIAL_ID);
        expect(first.props.children.type).toBe(HeroIdentityStep);
        expect(saveDraftAction).not.toHaveBeenCalled();
      });

      it("without ?reprise=1 (a reload), or with a position in the address: never the welcome", async () => {
        resumeWith(REAL_DRAFT);
        expect((await callPageRaw(MEMORIAL_ID)).props.children.type).toBe(GuidedFlowPause);
        const asked = await callPageRaw(MEMORIAL_ID, { reprise: "1", etape: "identity" });
        expect(asked.props.children.type).toBe(HeroIdentityStep);
      });

      it.each([
        [true, "publishedWithChanges"],
        [false, "published"],
        [null, "published"],
      ] as const)("published, changes to publish = %s: stage %s", async (changes, stage) => {
        hasUnpublishedChanges.mockResolvedValueOnce(changes);
        resumeWith(REAL_DRAFT, { ...PAST_EVERYTHING, status: "published" });
        const raw = await callPageRaw(MEMORIAL_ID, { reprise: "1" });
        expect(raw.props.children.type).toBe(ResumeWelcome);
        expect(snapshotOf(raw).stage).toBe(stage);
      });

      it.each([
        [true, "publishedWithChanges"],
        [false, "published"],
      ] as const)("UX-F — the end of the path, published, changes to publish = %s: stage %s", async (changes, stage) => {
        hasUnpublishedChanges.mockResolvedValueOnce(changes);
        resumeWith(REAL_DRAFT, { ...PAST_EVERYTHING, status: "published" });
        const raw = await callPageRaw(MEMORIAL_ID);
        expect(raw.props.children.type).toBe(GuidedFlowPause);
        expect(snapshotOf(raw).stage).toBe(stage);
      });

      it("UX-F — no other screen reads the changes to publish", async () => {
        resumeWith(REAL_DRAFT, { ...PAST_EVERYTHING, status: "published" });
        const raw = await callPageRaw(MEMORIAL_ID, { etape: "phrase" });
        expect(snapshotOf(raw).stage).toBeUndefined();
        expect(hasUnpublishedChanges).not.toHaveBeenCalled();
      });

      it("published: « Précédent » and a whole rubrique step over every locked screen", async () => {
        resumeWith(REAL_DRAFT, { ...PAST_EVERYTHING, status: "published" });
        const person = await callPageRaw(MEMORIAL_ID, queryOf(openSection("person")));
        expect(snapshotOf(person).revising).toBe("phrase");
        expect(snapshotOf(person).navigation.previous).toBeNull();
      });

      it("one answer opened from another goes back to it, not to the list", async () => {
        resumeWith(REAL_DRAFT);
        const from = openAnswer(HOME, "announcementPreview");
        const raw = await callPageRaw(MEMORIAL_ID, queryOf(openAnswer(from, "announcementText", { returnHere: true })));
        expect(raw.props.children.type).toBe(DeathNoticeAnnouncementStep);
        const back = await callPageRaw(MEMORIAL_ID, queryOf(afterSave(snapshotOf(raw).navigation.claim)));
        expect(snapshotOf(back).revising).toBe("announcementPreview");
      });
    });

    describe("Chef 03 / O05 — the full review (?parcours=revue)", () => {
      const snapshotOf = (raw: { props: { journey: { snapshot: Record<string, unknown> } } }) => raw.props.journey.snapshot;

      it("starts on the first screen, prefilled from the stored draft, marked as a review step — rendering writes nothing", async () => {
        resumeWith(REAL_DRAFT);
        const raw = await callPageRaw(MEMORIAL_ID, { parcours: "revue" });
        expect(raw.props.children.type).toBe(HeroIdentityStep);
        expect((raw.props.children.props.content as { hero: { displayName: string } }).hero.displayName).toBe("Real content");
        expect(snapshotOf(raw)).toMatchObject({ revising: "identity", review: true, reviewingSection: null });
        expect(saveDraftAction).not.toHaveBeenCalled();
      });

      it("?apres= gives the NEXT screen, computed from the stored draft — a reload shows the same step", async () => {
        resumeWith(REAL_DRAFT);
        const first = await callPageRaw(MEMORIAL_ID, { parcours: "revue", apres: "identity" });
        expect(snapshotOf(first)).toMatchObject({ revising: "phrase", review: true });
        const reloaded = await callPageRaw(MEMORIAL_ID, { parcours: "revue", apres: "identity" });
        expect(snapshotOf(reloaded).revising).toBe("phrase");
        expect(reloaded.props.children.type).toBe(first.props.children.type);
      });

      it("past the last screen: the normal route — the final screen on a finished memorial", async () => {
        resumeWith(REAL_DRAFT);
        const done = await callPageRaw(MEMORIAL_ID);
        expect(done.props.children.type).toBe(GuidedFlowPause);
        const last = (snapshotOf(done).sections as { screens: { id: string; accessible: boolean }[] }[])
          .flatMap((section) => section.screens)
          .filter((screen) => screen.accessible)
          .at(-1)!.id;
        const raw = await callPageRaw(MEMORIAL_ID, { parcours: "revue", apres: last });
        expect(raw.props.children.type).toBe(GuidedFlowPause);
        expect(snapshotOf(raw)).toMatchObject({ revising: null, review: false });
      });

      it("an unknown ?apres= starts from the beginning; a forged one can never jump forward", async () => {
        resumeWith(REAL_DRAFT);
        expect(snapshotOf(await callPageRaw(MEMORIAL_ID, { parcours: "revue", apres: "nope" })).revising).toBe("identity");
        // A04 is current and nothing after it was ever treated: the review
        // reaches A04, and never a screen after it (none is reopenable).
        resumeWith(
          variant({ A04: undefined, A09: undefined, A10: undefined, A11: undefined, A12: undefined, A13: undefined, A15: undefined, A16: undefined, A17: undefined }),
        );
        const raw = await callPageRaw(MEMORIAL_ID, { parcours: "revue", apres: "ceremonyMoment" });
        expect(raw.props.children.type).toBe(CeremonyMomentStep);
        expect(snapshotOf(raw).revising).toBeNull();
        const atA04 = await callPageRaw(MEMORIAL_ID, { parcours: "revue", apres: "announcementPreview" });
        expect(snapshotOf(atA04)).toMatchObject({ revising: "ceremonyMoment", review: true });
      });

      it("a published memorial: the review starts on the first editable screen and never opens a locked one", async () => {
        resumeWith(REAL_DRAFT, { ...PAST_EVERYTHING, status: "published" });
        const raw = await callPageRaw(MEMORIAL_ID, { parcours: "revue" });
        expect(snapshotOf(raw)).toMatchObject({ revising: "phrase", review: true });
        expect(raw.props.children.type).toBe(HeroPhraseStep);
        const afterNotice = await callPageRaw(MEMORIAL_ID, { parcours: "revue", apres: "announcementPreview" });
        expect(["traditions", "personSheet"]).toContain(snapshotOf(afterNotice).revising);
      });
    });

    describe("Chef 03 / O05 — a hand-edited ?apres= (accepted, documented behaviour)", () => {
      const reviewedOf = (raw: { props: { journey: { snapshot: { revising: string | null } } } }) =>
        raw.props.journey.snapshot.revising;

      it("finished memorial: ?apres=gallery skips to Contributions — a screen already reopenable — and writes nothing", async () => {
        resumeWith(REAL_DRAFT);
        const pause = await callPageRaw(MEMORIAL_ID);
        const reopenable = (pause.props.journey.snapshot.sections as { screens: { id: string; accessible: boolean }[] }[])
          .flatMap((section) => section.screens)
          .filter((screen) => screen.accessible)
          .map((screen) => screen.id);
        expect(reopenable).toContain("contributions");

        expect(reviewedOf(await callPageRaw(MEMORIAL_ID, { parcours: "revue" }))).toBe("identity");
        const forged = await callPageRaw(MEMORIAL_ID, { parcours: "revue", apres: "gallery" });
        expect(reviewedOf(forged)).toBe("contributions");
        expect(forged.props.children.type).toBe(ContributionsStep);
        // The same screen « Revoir » already opens: nothing beyond the family's own reach.
        expect(reviewedOf(await callPageRaw(MEMORIAL_ID, { etape: "contributions" }))).toBe("contributions");
        expect(saveDraftAction).not.toHaveBeenCalled();
      });

      it("never a screen not reached yet: past the current screen, the review stops on it", async () => {
        resumeWith(
          variant({ A04: undefined, A09: undefined, A10: undefined, A11: undefined, A12: undefined, A13: undefined, A15: undefined, A16: undefined, A17: undefined }),
        );
        for (const apres of ["ceremonyMoment", "traditions", "gallery"]) {
          const raw = await callPageRaw(MEMORIAL_ID, { parcours: "revue", apres });
          expect(raw.props.children.type).toBe(CeremonyMomentStep);
          for (const future of ["traditions", "personSheet", "gallery", "contributions"]) {
            expect(reviewedOf(raw)).not.toBe(future);
          }
        }
        expect(saveDraftAction).not.toHaveBeenCalled();
      });

      it("never a locked screen after publication, whatever ?apres= says", async () => {
        resumeWith(REAL_DRAFT, { ...PAST_EVERYTHING, status: "published" });
        const locked = ["identity", "announcementChoice", "ceremonyMoment"];
        for (const apres of ["nope", "identity", "reveal", "announcementPreview", "ceremonyMoment", "gallery"]) {
          const shown = reviewedOf(await callPageRaw(MEMORIAL_ID, { parcours: "revue", apres }));
          expect(locked).not.toContain(shown);
        }
        expect(saveDraftAction).not.toHaveBeenCalled();
      });
    });

    describe("Chef 03 / O05 — a locked current screen never blocks the family", () => {
      it("published, ceremony never answered (locked): the route shows the next editable screen, not the locked form", async () => {
        // Published right after the notice: the ceremony never answered, nothing after it treated.
        const unanswered = { A04: undefined, A09: undefined, A10: undefined, A11: undefined, A12: undefined, A13: undefined, A15: undefined, A16: undefined, A17: undefined };
        resumeWith(variant(unanswered), { ...PAST_EVERYTHING, status: "published" });
        const raw = await callPageRaw(MEMORIAL_ID);
        expect(raw.props.children.type).toBe(TraditionsStep);
        const ceremony = (raw.props.journey.snapshot.sections as { screens: { id: string }[] }[])
          .flatMap((section) => section.screens)
          .find((screen) => screen.id === "ceremonyMoment");
        expect(ceremony).toMatchObject({ accessible: false, locked: true });
        expect(saveDraftAction).not.toHaveBeenCalled();
      });

      it("the same draft unpublished: the ceremony question is shown, as before", async () => {
        resumeWith(variant({ A04: undefined, A09: undefined, A10: undefined, A11: undefined, A12: undefined, A13: undefined, A15: undefined, A16: undefined, A17: undefined }));
        expect((await callPage()).type).toBe(CeremonyMomentStep);
      });
    });

    describe("Chef 03 / O04 — after publication, no revision the server would refuse", () => {
      const PUBLISHED: StoredMemorialConfig = { ...PAST_EVERYTHING, status: "published" };

      it.each(["identity", "announcementChoice", "ceremonyMoment"])(
        "?etape=%s is ignored on a published memorial: the current screen is shown, the screen reads locked",
        async (etape) => {
          resumeWith(REAL_DRAFT, PUBLISHED);
          const raw = await callPageRaw(MEMORIAL_ID, { etape });
          expect(raw.props.journey.snapshot.revising).toBeNull();
          const state = raw.props.journey.snapshot.sections
            .flatMap((section: { screens: { id: string }[] }) => section.screens)
            .find((screen: { id: string }) => screen.id === etape);
          expect(state).toMatchObject({ accessible: false, locked: true });
        },
      );

      it.each([
        ["traditions", TraditionsStep],
        ["personSheet", PersonSheetStep],
        ["announcementText", DeathNoticeAnnouncementStep],
        ["phrase", HeroPhraseStep],
        ["reveal", HeroRevealStep],
      ] as const)("?etape=%s still reopens on a published memorial (editable after publication)", async (etape, component) => {
        resumeWith(REAL_DRAFT, PUBLISHED);
        expect((await callPage(MEMORIAL_ID, { etape })).type).toBe(component);
      });

      it("a draft memorial is never locked", async () => {
        resumeWith(REAL_DRAFT);
        expect((await callPage(MEMORIAL_ID, { etape: "identity" })).type).not.toBe(GuidedFlowPause);
        const raw = await callPageRaw(MEMORIAL_ID);
        const locked = raw.props.journey.snapshot.sections
          .flatMap((section: { screens: { locked: boolean }[] }) => section.screens)
          .filter((screen: { locked: boolean }) => screen.locked);
        expect(locked).toEqual([]);
      });
    });

    it.each([
      ["phrase", HeroPhraseStep],
      ["announcementText", DeathNoticeAnnouncementStep],
      ["ceremonyMoment", CeremonyMomentStep],
      ["traditions", TraditionsStep],
      ["personSheet", PersonSheetStep],
      ["gallery", GalleryStep],
    ] as const)("?etape=%s reopens that already-treated screen", async (etape, component) => {
      resumeWith(REAL_DRAFT);
      const result = await callPage(MEMORIAL_ID, { etape });
      expect(result.type).toBe(component);
    });

    describe("recette Builder V1 — « Changer l'ambiance » from the Preview (?apercu=1)", () => {
      beforeEach(() => resolveHeroCropStepData.mockResolvedValue({ media: { id: "m" }, readUrl: "https://signed/x" }));

      it("?etape=reveal&rubrique=person&apercu=1 reopens T08 marked to lead back to the Preview", async () => {
        resumeWith(REAL_DRAFT);
        const raw = await callPageRaw(MEMORIAL_ID, { etape: "reveal", rubrique: "person", apercu: "1" });
        expect(raw.props.children.type).toBe(HeroRevealStep);
        expect(raw.props.journey.snapshot.revising).toBe("reveal");
        expect(raw.props.journey.returnToPreview).toBe(true);
        expect(raw.props.openOnArrival).toBe(false);
        expect(raw.props.available).toBe(false);
      });

      it("without the flag, T08 is the ordinary revision (back to the rubrique)", async () => {
        resumeWith(REAL_DRAFT);
        const raw = await callPageRaw(MEMORIAL_ID, { etape: "reveal", rubrique: "person" });
        expect(raw.props.children.type).toBe(HeroRevealStep);
        expect(raw.props.journey.returnToPreview).toBe(false);
      });

      it("the flag never marks another screen (only T08 leads back to the Preview)", async () => {
        resumeWith(REAL_DRAFT);
        const raw = await callPageRaw(MEMORIAL_ID, { etape: "identity", apercu: "1" });
        expect(raw.props.journey.snapshot.revising).toBe("identity");
        expect(raw.props.journey.returnToPreview).toBe(false);
        expect(raw.props.openOnArrival).toBe(false);
      });

      it("?apercu=1 on the normal route asks the host to open the Preview again — only where it is available", async () => {
        resumeWith(REAL_DRAFT);
        const raw = await callPageRaw(MEMORIAL_ID, { apercu: "1" });
        expect(raw.props.children.type).toBe(GuidedFlowPause);
        expect(raw.props.available).toBe(true);
        expect(raw.props.openOnArrival).toBe(true);
        resumeWith(REAL_DRAFT);
        expect((await callPageRaw(MEMORIAL_ID)).props.openOnArrival).toBe(false);
        resumeWith(REAL_DRAFT);
        expect((await callPageRaw(MEMORIAL_ID, { apercu: "yes" })).props.openOnArrival).toBe(false);
      });
    });

    it("?etape=photo reopens PAGE C through its own data resolution on the raw draft", async () => {
      resolveHeroPhotoStepData.mockResolvedValue({ content: REAL_DRAFT.content, initialPhoto: null });
      resumeWith(REAL_DRAFT);
      const result = await callPage(MEMORIAL_ID, { etape: "photo" });
      expect(result.type).toBe(HeroPhotoStep);
      expect(resolveHeroPhotoStepData).toHaveBeenCalledWith(
        expect.anything(),
        OWNER_ACTOR,
        MEMORIAL_ID,
        REAL_DRAFT.content,
      );
    });

    it("never jumps forward: a future screen in ?etape= is ignored and the current screen is shown", async () => {
      resumeWith(variant({ A04: undefined, A09: undefined, A13: undefined }));
      const raw = await callPageRaw(MEMORIAL_ID, { etape: "gallery" });
      expect(raw.props.children.type).toBe(CeremonyMomentStep);
      expect(raw.props.journey.snapshot.revising).toBeNull();
    });

    it("never reopens a hidden screen: the notice text with A00 = no is ignored", async () => {
      resumeWith(variant({ A00: { status: "completed", answer: "no" } }));
      const result = await callPage(MEMORIAL_ID, { etape: "announcementText" });
      expect(result.type).toBe(GuidedFlowPause);
    });

    it.each([["javascript:alert(1)"], ["T03"], [""], [["identity", "phrase"]]] as const)(
      "ignores a malformed ?etape= (%j)",
      async (etape) => {
        resumeWith(REAL_DRAFT);
        const result = await callPage(MEMORIAL_ID, { etape: etape as string | string[] });
        expect(result.type).toBe(GuidedFlowPause);
      },
    );

    it("a screen treated earlier stays reopenable even when an earlier one became current again", async () => {
      // e.g. A04 to answer again while the gallery was already treated.
      resumeWith(variant({ A04: undefined, A09: undefined }));
      const result = await callPage(MEMORIAL_ID, { etape: "gallery" });
      expect(result.type).toBe(GalleryStep);
    });

    it("the current screen in ?etape= is simply the normal route (not a revision)", async () => {
      resumeWith(variant({ A04: undefined, A09: undefined }));
      const raw = await callPageRaw(MEMORIAL_ID, { etape: "ceremonyMoment" });
      expect(raw.props.children.type).toBe(CeremonyMomentStep);
      expect(raw.props.children.key).toBeNull();
      expect(raw.props.journey.snapshot.revising).toBeNull();
    });

    it("opening a revision writes nothing — no draft save, no action call", async () => {
      resumeWith(REAL_DRAFT);
      await callPage(MEMORIAL_ID, { etape: "identity" });
      expect(saveDraftAction).not.toHaveBeenCalled();
      expect(draftRepositoryInstance.saveDraftContent).not.toHaveBeenCalled();
    });

    it("a revised screen saves through the same bound saveDraftAction (authorized id)", async () => {
      resumeWith(REAL_DRAFT, PAST_EVERYTHING, "authorized-id");
      const result = await callPage("claimed-id", { etape: "phrase" });
      await result.props.persist({ edited: true });
      expect(saveDraftAction).toHaveBeenCalledWith("authorized-id", { edited: true });
    });
  });

  it("resolves notFoundOrForbidden from resumeBuilderSession the same way as a denied authorization", async () => {
    getHeritageActor.mockResolvedValue(OWNER_ACTOR);
    authorizeMemorialForRequest.mockResolvedValue({
      status: "granted",
      ownerId: "owner-a",
      memorialId: MEMORIAL_ID,
    });
    resumeBuilderSession.mockResolvedValue({ status: "notFoundOrForbidden" });

    await expect(callPage()).rejects.toThrow("NOT_FOUND");
    expect(BuilderShell).not.toHaveBeenCalled();
  });

  it("renders a controlled failure notice on a genuine repository error — never a crash, never a fixture", async () => {
    getHeritageActor.mockResolvedValue(OWNER_ACTOR);
    authorizeMemorialForRequest.mockResolvedValue({
      status: "granted",
      ownerId: "owner-a",
      memorialId: MEMORIAL_ID,
    });
    resumeBuilderSession.mockResolvedValue({ status: "error", reason: "connection reset" });

    const result = await callPage();

    expect(BuilderShell).not.toHaveBeenCalled();
    expect(notFound).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain("connection reset");
  });

  it("renders a controlled notice on a draft anomaly, still carrying no fixture and no crash", async () => {
    getHeritageActor.mockResolvedValue(OWNER_ACTOR);
    authorizeMemorialForRequest.mockResolvedValue({
      status: "granted",
      ownerId: "owner-a",
      memorialId: MEMORIAL_ID,
    });
    resumeBuilderSession.mockResolvedValue({ status: "draftAnomaly", memorial: CONFIGURED_MEMORIAL });

    await callPage();

    expect(BuilderShell).not.toHaveBeenCalled();
    expect(notFound).not.toHaveBeenCalled();
  });
});

/**
 * Source-level guards, same technique as
 * lib/auth/heritage-session.test.ts's "declared signature" describe
 * block: fail loudly the moment somebody reintroduces exactly the
 * shortcut these missions exist to close, even before it is exploited.
 *
 * Comments are stripped before matching. This route's docstring
 * legitimately names what it does NOT use (the demo fixtures, the
 * composing repository, the snapshots table) to explain why — and
 * explaining a decision must never look identical to reversing it.
 */
describe("BuilderMemorialPage — durable guards on the real Builder path", () => {
  const SOURCE = readFileSync(path.resolve(import.meta.dirname, "page.tsx"), "utf8");
  const CODE = SOURCE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

  it("never imports the demo fixtures", () => {
    expect(CODE).not.toMatch(/demo-memorials/);
  });

  it("never imports the memorial-ownership repository or the service-role client directly — the single, already-tested boundary (authorizeMemorialForRequest) is the only ownership check", () => {
    expect(CODE).not.toMatch(/memorial-ownership-repository/);
    expect(CODE).not.toMatch(/service-role-client/);
  });

  /**
   * Mission 021B, decision 1. `SupabaseMemorialRepository.findById()`
   * composes `memorials`, `memorial_drafts` AND
   * `memorial_published_snapshots`. Reaching the Builder through it
   * would force a client-role privilege on a table the Builder displays
   * nothing from — which the Mission 021B migration deliberately does
   * not grant, and scripts/db/test-local.sh asserts stays closed. A
   * regression here would pass every behavioural test and fail only in
   * production, as `permission denied`.
   */
  it("never reads memorial_published_snapshots, directly or through the composing repository", () => {
    expect(CODE).not.toMatch(/memorial_published_snapshots/);
    expect(CODE).not.toMatch(/SupabaseMemorialRepository/);
    expect(CODE).not.toMatch(/memorial-repository/);
    expect(CODE).toMatch(/SupabaseMemorialConfigRepository/);
  });

  /**
   * Mission 021B, decision 2. A closure over a server-side repository
   * both crosses the client boundary illegally and authorizes once per
   * render instead of once per save.
   */
  it("hands BuilderShell a bound Server Action as `persist`, never a closure over a repository", () => {
    expect(CODE).toMatch(/persist=\{saveDraftAction\.bind\(null, access\.memorialId\)\}/);
    expect(CODE).not.toMatch(/persist=\{\(content\)/);
    expect(CODE).not.toMatch(/saveDraftContent/);
  });

  it("B02-L2 — never shows T02 and never writes the editorial context (historical data only)", () => {
    expect(CODE).not.toMatch(/ContextStep/);
    expect(CODE).not.toMatch(/saveEditorialContext/);
    // Read only for the Welcome's "nobody has started" check — never for routing.
    expect(CODE.match(/resumed\.memorial\.editorialContext/g) ?? []).toHaveLength(1);
    expect(CODE).toMatch(/needsWelcome\(resumed\.memorial\.editorialContext, resumed\.draft\.content\)/);
  });

  it("never deduces the editorial context from a death date, an offer, or a culture — the source has no such signal in scope", () => {
    expect(CODE).not.toMatch(/deathDate|dateOfDeath|offerId|culture/i);
  });

  /**
   * Mission 039B — the skin guard. `resumed.memorial.skin` (the family's
   * real cultural skin) is now a legitimate, deliberate read: passed
   * straight through as a prop so `DeathNoticePreviewStep` can decide
   * whether A03 has a real renderer for it (see that component's own
   * docstring, "The skin guard"). Mission 042 adds a second, equally
   * deliberate read: `TraditionsStep` receives the same re-validated
   * `skin`, used ONLY to narrow `resolveAvailableTraditionSuggestions`'s
   * catalog (config/tradition-suggestions.ts) — never to infer or
   * pre-select a practice, and never combined with `editorialContext` in
   * the same statement, the one thing this guard actually exists to
   * prevent. `.skin` (word boundary — `.skinVariant` never matches it, no
   * `\w` boundary between "skin" and "Variant") must appear EXACTLY these
   * two places, both a plain `skin={resumed.memorial.skin}` JSX prop,
   * plus Étape 3's own two (QG Q1): the skin is re-validated once
   * (`resolveSkinRuntime(resumed.memorial.skin)`) and its result read
   * once, ONLY to ask the renderer registry whether a Hero renderer
   * exists for it — the Preview's availability, never anything else.
   * Plus « Gérer les rubriques visibles »' one: the raw skin handed,
   * through `memorialSkinId`, to `composeMemorial` (which re-validates
   * it) to list the sections the family can hide — never anything else.
   */
  it("the legitimate `memorial.skin` reads (A03's and A09's skin guards, Étape 3's Hero-renderer check) are never used to deduce editorialContext", () => {
    const skinMatches = CODE.match(/\.skin\b/g) ?? [];
    expect(skinMatches).toHaveLength(8); // exactly these eight occurrences
    // 13-L2 — T07's double crop and T08's selection: the collections
    // offered, decided server-side.
    expect(CODE.match(/builderCollectionChoices\(resumed\.memorial\.skin, \{ ownerId: access\.ownerId \}\)/g) ?? []).toHaveLength(1);
    // 13-B.02 — T08's collections keep the stored universe.
    expect(CODE.match(/collections=\{offeredCollections\}/g) ?? []).toHaveLength(1);
    expect(CODE.match(/initialUniverse=\{memorialUniverse\}/g) ?? []).toHaveLength(1);
    // 13-L2 — T08: the stored collection, the revision's starting point,
    // and the expected value of the one collection write.
    expect(CODE.match(/initialSkin=\{resumed\.memorial\.skin\}/g) ?? []).toHaveLength(1);
    expect(CODE.match(/saveSkinAction\.bind\(null, access\.memorialId, resumed\.memorial\.skin\)/g) ?? []).toHaveLength(1);
    expect(CODE.match(/const memorialSkinId = resumed\.memorial\.skin;/g) ?? []).toHaveLength(1);
    expect(CODE.match(/memorialSkinId/g) ?? []).toHaveLength(10);
    // 13-B.13 — A15 and A16: the stored identity, for their own preview only.
    expect(CODE.match(/skin=\{memorialSkinId\}\s+artisticUniverse=\{memorialUniverse\}/g) ?? []).toHaveLength(2);
    // UX-H — the style studio: what is stored, and what the server offers for it.
    expect(CODE.match(/offeredArtisticIdentities\(memorialSkinId, collectionActor\)/g) ?? []).toHaveLength(1);
    expect(CODE.match(/stored: \{\s+skin: memorialSkinId,/g) ?? []).toHaveLength(1);
    // UX-B — does the selected collection offer several ambiances?
    expect(CODE.match(/offersStoredAmbianceChoice\(memorialSkinId, memorialUniverse\)/g) ?? []).toHaveLength(1);
    // 13-L2-E — the comparison only ever targets the OTHER offered collections.
    expect(CODE.match(/offeredCollections\.filter\(\(id\) => id !== memorialSkinId\)/g) ?? []).toHaveLength(1);
    // 13-L2-R1 — « Choisir cette collection »: T08 opens on the compared
    // collection only for the reveal revision from the Preview, and only on
    // the OTHER offered one; the claim reaches T08 alone and writes nothing.
    expect(
      CODE.match(
        /fromPreview && query\.etape === "reveal" \? otherCollections\.find\(\(id\) => id === query\.collection\)/g,
      ) ?? [],
    ).toHaveLength(1);
    expect(CODE.match(/initialChoice=\{adoptedCollection\}/g) ?? []).toHaveLength(1);
    expect(CODE.match(/adoptedCollection/g) ?? []).toHaveLength(2);
    // 13-L2-D — « Changer de style »: the same server-side decision,
    // for the AUTHORIZED owner.
    expect(CODE.match(/const collectionActor = \{ ownerId: access\.ownerId \};/g) ?? []).toHaveLength(1);
    expect(CODE.match(/const offeredCollections = collectionChoicesKeepingUniverse\(memorialSkinId, memorialUniverse, collectionActor\);/g) ?? []).toHaveLength(1);
    expect(CODE.match(/skin=\{resumed\.memorial\.skin\}/g) ?? []).toHaveLength(2);
    expect(CODE.match(/resolveSkinRuntime\(resumed\.memorial\.skin\)/g) ?? []).toHaveLength(1);
    expect(
      CODE.match(/resolveSectionRenderer\("hero", memorialSkin\.status === "resolved" \? memorialSkin\.skin : null\)/g) ?? [],
    ).toHaveLength(1);
    // The original danger this guard exists for: `editorialContext`
    // COMPUTED from `skin` — an assignment or a ternary. There is no
    // `editorialContext =` assignment anywhere in this route at all (it
    // is only ever READ off `resumed.memorial.editorialContext`); a
    // window-based regex between the two tokens would false-positive on
    // the large, unrelated JSX in between, so this checks the two actual
    // danger shapes directly instead. `(?!\{)` excludes the ubiquitous,
    // legitimate JSX prop shape
    // (`editorialContext={resumed.memorial.editorialContext}`) — a real
    // assignment (`editorialContext = ...`) is never followed by `{`.
    expect(CODE).not.toMatch(/editorialContext\s*=(?!\{)[^=]/);
    expect(CODE).not.toMatch(/skin\s*===?\s*["'`](?:musulman|juif|hindou|intemporel)["'`]\s*\?/);
  });
});

// ---------------------------------------------------------------------
// Étape 3 — Preview réel: every Guided Flow screen sits in one
// BuilderPreviewHost; the page alone decides whether the Preview is
// available on it.
// ---------------------------------------------------------------------

describe("BuilderMemorialPage — Étape 3 Preview host", () => {
  const PAST_EVERYTHING_UNCONFIGURED: StoredMemorialConfig = { ...CONFIGURED_MEMORIAL, slug: null };

  function withGuidedFlow(guidedFlow: Record<string, unknown>): MemorialVersion {
    return {
      content: { ...REAL_DRAFT.content, guidedFlow } as MemorialVersion["content"],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
  }

  function flowWithout(step: string): Record<string, unknown> {
    return Object.fromEntries(Object.entries(REAL_DRAFT_CONTENT_BASE.guidedFlow).filter(([id]) => id !== step));
  }
  // A00 = yes: without A01's own record, the "yes" is no longer derived.
  const FLOW_WITHOUT_A01 = { ...flowWithout("A01"), A00: { status: "completed", answer: "yes" } };
  const FLOW_WITHOUT_T08 = flowWithout("T08");

  beforeEach(() => {
    getHeritageActor.mockReset();
    authorizeMemorialForRequest.mockReset();
    resumeBuilderSession.mockReset();
    resolveHeroCropStepData.mockReset();
    reconcileHeroMediaOnResume.mockReset();
    reconcileHeroMediaOnResume.mockImplementation(
      (_deps: unknown, _actor: unknown, _memorialId: string, content: unknown) => Promise.resolve(content),
    );
    loadMemorialPreviewAction.mockClear();
    getHeritageActor.mockResolvedValue(OWNER_ACTOR);
    authorizeMemorialForRequest.mockResolvedValue({ status: "granted", ownerId: "owner-a", memorialId: "authorized-id" });
  });

  async function hostFor(memorial: StoredMemorialConfig, draft: MemorialVersion) {
    resumeBuilderSession.mockResolvedValue({ status: "resumable", memorial, draft });
    const result = await callPageRaw("claimed-id");
    expect(result.type).toBe(BuilderPreviewHost);
    return result;
  }

  it("T01: wrapped, never available, no language yet", async () => {
    const host = await hostFor(UNCONFIGURED_MEMORIAL, REAL_DRAFT);
    expect(host.props.children.type).toBe(LanguageStep);
    expect(host.props.available).toBe(false);
    expect(host.props.language).toBeNull();
  });

  it("before T08: wrapped, never available", async () => {
    const host = await hostFor(PAST_EVERYTHING_UNCONFIGURED, withGuidedFlow({}));
    expect(host.props.children.type).not.toBe(GuidedFlowPause);
    expect(host.props.available).toBe(false);
  });

  it("T08 Reveal (Hero): never available, even though the Hero is complete", async () => {
    resolveHeroCropStepData.mockResolvedValue({ media: { id: "m" }, readUrl: "https://storage.test/signed/r" });
    const host = await hostFor(PAST_EVERYTHING_UNCONFIGURED, withGuidedFlow(FLOW_WITHOUT_T08));
    expect(host.props.children.type).toBe(HeroRevealStep);
    expect(host.props.available).toBe(false);
  });

  it("after T08: available on a Guided Flow screen (A01)", async () => {
    const host = await hostFor(PAST_EVERYTHING_UNCONFIGURED, withGuidedFlow(FLOW_WITHOUT_A01));
    expect(host.props.children.type).toBe(DeathNoticeAnnouncementStep);
    expect(host.props.available).toBe(true);
    expect(host.props.language).toBe("fr");
  });

  it("A03 Reveal (Avis): never available, though T08 is done", async () => {
    const host = await hostFor(PAST_EVERYTHING_UNCONFIGURED, withGuidedFlow(REAL_DRAFT_CONTENT_BASE.guidedFlow));
    expect(host.props.children.type).toBe(DeathNoticePreviewStep);
    expect(host.props.available).toBe(false);
  });

  it.each(["announcement", "remembrance", null] as const)("the resting screen (GuidedFlowPause), historical context %s: available", async (ctx) => {
    const host = await hostFor({ ...PAST_EVERYTHING_UNCONFIGURED, editorialContext: ctx }, REAL_DRAFT);
    expect(host.props.children.type).toBe(GuidedFlowPause);
    expect(host.props.available).toBe(true);
  });

  it.each(["musulman", "juif", "hindou"] as const)(
    "QG Q1: a %s memorial (no Hero renderer) never gets the Preview — no Intemporel fallback",
    async (skin) => {
      const host = await hostFor({ ...PAST_EVERYTHING_UNCONFIGURED, skin }, REAL_DRAFT);
      expect(host.props.children.type).toBe(GuidedFlowPause);
      expect(host.props.available).toBe(false);
    },
  );

  it("an invalid stored skin never gets the Preview", async () => {
    const host = await hostFor(
      { ...PAST_EVERYTHING_UNCONFIGURED, skin: "occidental" as StoredMemorialConfig["skin"] },
      REAL_DRAFT,
    );
    expect(host.props.available).toBe(false);
  });

  it("loadPreview is the preview action bound to the AUTHORIZED id — and nothing else", async () => {
    const host = await hostFor(PAST_EVERYTHING_UNCONFIGURED, REAL_DRAFT);
    await host.props.loadPreview();
    expect(loadMemorialPreviewAction).toHaveBeenCalledTimes(1);
    expect(loadMemorialPreviewAction).toHaveBeenCalledWith("authorized-id");
  });

  it("rendering the page never loads the Preview by itself", async () => {
    await hostFor(PAST_EVERYTHING_UNCONFIGURED, REAL_DRAFT);
    expect(loadMemorialPreviewAction).not.toHaveBeenCalled();
  });

  it("QG 008 Lot 3: publish is the publication action bound to the AUTHORIZED id, never called by rendering", async () => {
    publishFromPreviewAction.mockClear();
    const host = await hostFor(PAST_EVERYTHING_UNCONFIGURED, REAL_DRAFT);
    expect(publishFromPreviewAction).not.toHaveBeenCalled();
    await host.props.publish(5, "c".repeat(64), ["m1"]);
    expect(publishFromPreviewAction).toHaveBeenCalledExactlyOnceWith("authorized-id", 5, "c".repeat(64), ["m1"]);
  });

  it("QG 008 Lot 3: the authenticated resting screen leads to the Preview (openPreview)", async () => {
    const host = await hostFor(PAST_EVERYTHING_UNCONFIGURED, REAL_DRAFT);
    expect(host.props.children.type).toBe(GuidedFlowPause);
    expect(host.props.children.props.openPreview).toBe(true);
  });
});
