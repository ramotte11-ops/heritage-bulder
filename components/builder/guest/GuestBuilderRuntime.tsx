"use client";

import { collectionChoicesKeepingUniverse, offeredArtisticIdentities } from "@/lib/memorial/artistic-choices";
import { builderCollectionChoices } from "@/lib/memorial/collection-access";
import { cloneElement, isValidElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DraftRevisionProvider } from "@/lib/builder/draft-revision";
import type { DraftSaveTransport } from "@/lib/builder/draft-revision";
import {
  BuilderStepCompletionProvider,
} from "@/components/builder/journey/journey-context";
import { BuilderOpening } from "@/components/builder/BuilderOpening";
import { GuidedFlowPause } from "@/components/builder/GuidedFlowPause";
import { BuilderPreviewHost } from "@/components/builder/preview/BuilderPreviewHost";
import { LanguageStep } from "@/components/builder/LanguageStep";
import { WelcomeStep } from "@/components/builder/WelcomeStep";
import { HeroIdentityStep } from "@/components/builder/HeroIdentityStep";
import { AnnouncementChoiceStep } from "@/components/builder/AnnouncementChoiceStep";
import { HeroPhraseStep } from "@/components/builder/HeroPhraseStep";
import { HeroPhotoStep } from "@/components/builder/HeroPhotoStep";
import { HeroCropStep } from "@/components/builder/HeroCropStep";
import { HeroRevealStep } from "@/components/builder/HeroRevealStep";
import { DeathNoticeAnnouncementStep } from "@/components/builder/DeathNoticeAnnouncementStep";
import { DeathNoticePrecisionsStep } from "@/components/builder/DeathNoticePrecisionsStep";
import { DeathNoticePreviewStep } from "@/components/builder/DeathNoticePreviewStep";
import { CeremonyMomentStep } from "@/components/builder/CeremonyMomentStep";
import { CeremonyDateTimeStep } from "@/components/builder/CeremonyDateTimeStep";
import { CeremonyVenueStep } from "@/components/builder/CeremonyVenueStep";
import { CeremonyAddressStep } from "@/components/builder/CeremonyAddressStep";
import { CeremonyProgrammeStep } from "@/components/builder/CeremonyProgrammeStep";
import { CeremonyNoteStep } from "@/components/builder/CeremonyNoteStep";
import { TraditionsStep } from "@/components/builder/TraditionsStep";
import { PersonSheetStep } from "@/components/builder/PersonSheetStep";
import { ContributionsStep } from "@/components/builder/ContributionsStep";
import { VideoStep } from "@/components/builder/VideoStep";
import { MusicStep } from "@/components/builder/MusicStep";
import { GuestGalleryStepAdapter } from "@/components/builder/guest/GuestGalleryStepAdapter";
import { GuestJourneyProvider, type GuestJourneyMoves } from "@/components/builder/guest/GuestJourneyProvider";
import {
  guestDraftSkin,
  GuestBuilderRuntimeError,
  createGuestDraftSaveTransport,
  loadOrCreateGuestDraft,
  resolveGuestBuilderStage,
  saveGuestDraftLanguage,
  startNewGuestDraft,
  type GuestBuilderDraftStore,
} from "@/lib/guest-draft/guest-builder-runtime";
import { createIndexedDbGuestDraftV3Store, type GuestDraftV3Store } from "@/lib/guest-draft/guest-draft-v3-store";
import type { GuestDraftV3 } from "@/lib/guest-draft/guest-draft-v3";
import {
  completeGuestHeroCrop,
  completeGuestHeroPhoto,
  completeGuestHeroReveal,
  confirmGuestArtisticTrial,
  guestArtisticValues,
  isGuestHeroRevealComplete,
  guestHeroStepProgress,
  loadGuestHeroPhoto,
  reopenGuestHeroFrom,
  reopenGuestHeroPhoto,
  type GuestHeroStep,
  saveGuestHeroCrop,
  savePreparedGuestHeroPhoto,
  type GuestHeroMediaOptions,
} from "@/lib/guest-draft/guest-hero-media";
import {
  loadGuestPreview,
  toMemorialPreviewResult,
  type GuestPreviewSession,
} from "@/lib/guest-draft/guest-preview";
import {
  guestCurrentJourneyScreen,
  hasGuestJourney,
  resolveGuestJourney,
  resolveGuestNavigation,
  resolveGuestStepStates,
} from "@/lib/guest-draft/guest-journey";
import { readGuestArrival, type GuestArrival } from "@/lib/guest-draft/guest-arrival";
import { asksForNewTribute, settleNewTribute } from "@/lib/guest-draft/guest-entry";
import { readEntry } from "@/lib/builder/use-history-guard";
import { isJourneyStarted } from "@/lib/builder/guided-flow/resume-welcome";
import { offersStoredAmbianceChoice, shownAmbiance } from "@/config/artistic-catalogue";
import { readHero } from "@/lib/memorial/hero";
import { readHeroForEditing } from "@/lib/builder/guided-flow/hero-step";
import type { StyleStudioPort } from "@/components/builder/style/style-studio-context";
import { ResumeWelcome } from "@/components/builder/journey/ResumeWelcome";
import { readGuestPosition, saveGuestPosition } from "@/lib/guest-draft/guest-position";
import type { JourneyScreenId } from "@/lib/builder/guided-flow/journey";
import {
  HOME,
  afterSave,
  parseNavigation,
  pinNavigation,
  serializeNavigation,
  type NavigationClaim,
  type NavigationState,
} from "@/lib/builder/guided-flow/navigation";
import { readLastStep, rememberLastStep, resolveLastStep } from "@/lib/builder/guided-flow/last-step";
import type { LocalPhotoSnapshot } from "@/lib/media/local-photo";
import { createUuidV4 } from "@/lib/browser/uuid-v4";
import { durableSaveHref, GuestDurableSaveEntry } from "./GuestDurableSaveEntry";
import { GuestRecoveryScreen, reportGuestRecovery } from "./GuestRecoveryScreen";
import { isLanguage, type Language } from "@/config/languages";
import { OwnerSpaceProvider } from "../owner-space";

type GuestBuilderStore = GuestBuilderDraftStore & Pick<
  GuestDraftV3Store,
  "startNew" | "isStillOpen" | "readPhoto" | "addPhoto" | "replacePhoto" | "updatePhotoPlacement" | "removePhoto"
>;

type RuntimeState =
  | { status: "loading" }
  | {
      status: "ready";
      store: GuestBuilderStore;
      draft: GuestDraftV3;
      heroPhoto: LocalPhotoSnapshot | null;
      heroReadUrl: string | null;
      /** UX-A — the position, by the engine the route reads from its URL. */
      view: NavigationState;
      /** UX-B — the return welcome is shown over that position. */
      welcome: boolean;
      /** UX-G — on the welcome: the screen the family was on when it left. */
      lastStep?: NavigationClaim | null;
    }
  | { status: "error"; reason: string };

/** The return welcome, as a history entry's position. */
const WELCOME_POSITION = "accueil";

/** The catalog screen shown: the revised one, else where the family stopped. */
function shownScreen(draft: GuestDraftV3, view: NavigationState): JourneyScreenId | null {
  return view.revising ?? guestCurrentJourneyScreen(draft);
}

/** Only T08 renders the Hero from a `blob:` read URL. */
function showsReveal(draft: GuestDraftV3, view: NavigationState): boolean {
  return hasGuestJourney(draft) && shownScreen(draft, view) === "reveal";
}

export interface GuestBuilderRuntimeProps {
  /** UX-F (F09) — the account whose local drafts are opened (`/owner/creer`);
   * `null`, the guest draft (`/creer`). The caller has verified it. */
  account?: string | null;
  /** Injection points exist for deterministic browser-contract tests only. */
  createStore?: (account: string | null) => GuestBuilderStore;
  createId?: () => string;
  now?: () => string;
  createObjectUrl?: (blob: Blob) => string;
  revokeObjectUrl?: (url: string) => void;
  /** QG 003 — « Réessayer » on a stuck or failed load (never destructive). */
  reload?: () => void;
  loadingTimeoutMs?: number;
  /** UX-B — how the family arrived (a return is welcomed). */
  readArrival?: () => GuestArrival;
}

/** QG 003 — after this, a still-loading draft shows a visible way out. */
export const GUEST_LOADING_TIMEOUT_MS = 12_000;

function defaultReload(): void {
  window.location.reload();
}

/** The family's language when no draft is readable: the browser's own
 * preference among the supported ones, else French (first market). */
function fallbackLanguage(): Language {
  const preferred = typeof navigator === "undefined" ? "" : navigator.language.slice(0, 2).toLowerCase();
  return isLanguage(preferred) ? preferred : "fr";
}

function defaultCreateStore(account: string | null): GuestBuilderStore {
  return createIndexedDbGuestDraftV3Store(account);
}

function defaultCreateId(): string {
  return createUuidV4();
}

function defaultNow(): string {
  return new Date().toISOString();
}

function defaultCreateObjectUrl(blob: Blob): string {
  return URL.createObjectURL(blob);
}

function defaultRevokeObjectUrl(url: string): void {
  URL.revokeObjectURL(url);
}

/**
 * Entry for the existing Builder screens backed by the single local guest
 * draft. It reuses the existing T06/T07/T08, A01/A02/A03 and A04-A14
 * screens through the existing A13 Gallery, the M7 A15 Contributions and the VID-06 A16 Video, then rests on the existing
 * Guided Flow pause (without the owner space a guest does not have yet).
 *
 * QG 003 — from T08 on, every screen sits in the one `BuilderPreviewHost`,
 * exactly like the authenticated route: « Voir l'aperçu » drains the
 * step's local autosave, then `loadGuestPreview` re-reads the SAVED local
 * draft and its blobs and assembles the real Memorial — no network, no
 * Supabase. Each opening's `blob:` URLs are revoked when the Preview
 * closes, before the next opening, and on unmount.
 *
 * QG 005-B — from the first Hero question on, « Mon parcours » works as on
 * the authenticated route (`GuestJourneyProvider`, the journey computed
 * from the local draft by `resolveGuestJourney`): any reached screen can be
 * reopened with « Revoir », its Continue leads back to the rubrique, then
 * the normal progression resumes; « Changer l'ambiance » leads from the
 * Preview to T08 and back to the Preview.
 *
 * Only a development page routes it (`app/pilote/builder-invite/page.dev.tsx`);
 * no production route imports this component.
 */
export function GuestBuilderRuntime({
  account = null,
  createStore = defaultCreateStore,
  createId = defaultCreateId,
  now = defaultNow,
  createObjectUrl = defaultCreateObjectUrl,
  revokeObjectUrl = defaultRevokeObjectUrl,
  reload = defaultReload,
  loadingTimeoutMs = GUEST_LOADING_TIMEOUT_MS,
  readArrival = readGuestArrival,
}: GuestBuilderRuntimeProps) {
  const [runtime, setRuntime] = useState<RuntimeState>({ status: "loading" });
  const draftRef = useRef<GuestDraftV3 | null>(null);
  const heroPhotoRef = useRef<LocalPhotoSnapshot | null>(null);
  const heroReadUrlRef = useRef<string | null>(null);
  const claimRef = useRef<NavigationClaim>(HOME);
  const previewSessionRef = useRef<GuestPreviewSession | null>(null);
  const mountedRef = useRef(true);
  // QG 003 — a load that never settles becomes a visible screen.
  const [loadingSlow, setLoadingSlow] = useState(false);
  const [recovery, setRecovery] = useState<"idle" | "pending" | "failed">("idle");

  useEffect(() => {
    if (runtime.status !== "loading") return;
    const timer = setTimeout(() => setLoadingSlow(true), loadingTimeoutMs);
    return () => clearTimeout(timer);
  }, [loadingTimeoutMs, runtime.status]);

  useEffect(() => {
    let active = true;
    const store = createStore(account);
    void (async () => {
      try {
        const startNew = account !== null && asksForNewTribute();
        const draft = startNew
          ? await startNewGuestDraft({ store, createId, now })
          : await loadOrCreateGuestDraft({ store, createId, now });
        if (startNew && active) settleNewTribute();
        // UX-A — a reload comes back to the screen the family was on.
        // UX-B — a voluntary return to a started draft is welcomed first.
        // Reloaded, the welcome stays too: its history entry says so.
        const returning = readArrival() === "return"
          || readEntry(window.history.state).heritagePosition === WELCOME_POSITION;
        const welcome = returning && hasGuestJourney(draft) && isJourneyStarted(resolveGuestJourney(draft));
        const lastStep = welcome ? resolveLastStep(readLastStep(draft.draftId), resolveGuestJourney(draft)) : null;
        if (welcome) saveGuestPosition(draft.draftId, HOME);
        const view = resolveGuestNavigation(draft, welcome ? HOME : readGuestPosition(draft.draftId));
        // QG 003 — an unreadable Hero photo (seen on Chrome mobile) no longer
        // blocks the whole draft: the draft opens, and the step that needs
        // the photo shows the recovery screen instead.
        let heroPhoto: LocalPhotoSnapshot | null = null;
        let heroReadUrl: string | null = null;
        try {
          heroPhoto = await loadGuestHeroPhoto(store, draft);
          heroReadUrl = heroPhoto !== null && showsReveal(draft, view)
            ? createObjectUrl(heroPhoto.blob)
            : null;
        } catch {
          reportGuestRecovery("hero_photo_unreadable");
          heroPhoto = null;
          heroReadUrl = null;
        }
        if (!active) {
          if (heroReadUrl !== null) revokeObjectUrl(heroReadUrl);
          return;
        }
        draftRef.current = draft;
        heroPhotoRef.current = heroPhoto;
        heroReadUrlRef.current = heroReadUrl;
        claimRef.current = view.claim;
        setRuntime({ status: "ready", store, draft, heroPhoto, heroReadUrl, view, welcome, lastStep });
      } catch (error: unknown) {
        if (!active) return;
        setRuntime({
          status: "error",
          reason: error instanceof GuestBuilderRuntimeError || (error instanceof Error && "reason" in error)
            ? String((error as { reason: string }).reason)
            : "unavailable",
        });
      }
    })();
    return () => {
      active = false;
      if (heroReadUrlRef.current !== null) {
        revokeObjectUrl(heroReadUrlRef.current);
        heroReadUrlRef.current = null;
      }
    };
  }, [account, createId, createObjectUrl, createStore, now, readArrival, revokeObjectUrl]);

  const releasePreview = useCallback(() => {
    previewSessionRef.current?.release();
    previewSessionRef.current = null;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      releasePreview();
    };
  }, [releasePreview]);

  const acceptDraft = useCallback((draft: GuestDraftV3) => {
    draftRef.current = draft;
  }, []);

  /** Shows the latest saved draft at the position `next` gives from the
   * present one — the one place the displayed screen changes. */
  const show = useCallback((next: (from: NavigationClaim) => NavigationClaim) => {
    const draft = draftRef.current;
    if (draft === null) return;
    const view = resolveGuestNavigation(draft, next(claimRef.current));
    claimRef.current = view.claim;
    saveGuestPosition(draft.draftId, view.claim);
    rememberLastStep(draft.draftId, view.claim);
    const heroPhoto = heroPhotoRef.current;
    const onReveal = showsReveal(draft, view);
    let heroReadUrl = heroReadUrlRef.current;
    if (onReveal && heroPhoto !== null && heroReadUrl === null) {
      heroReadUrl = createObjectUrl(heroPhoto.blob);
      heroReadUrlRef.current = heroReadUrl;
    } else if (!onReveal && heroReadUrl !== null) {
      revokeObjectUrl(heroReadUrl);
      heroReadUrl = null;
      heroReadUrlRef.current = null;
    }
    setRuntime((current) => current.status === "ready"
      ? { ...current, draft, heroPhoto, heroReadUrl, view, welcome: false }
      : current);
  }, [createObjectUrl, revokeObjectUrl]);

  // A step's Continue is saved: the next position, from the draft as just
  // saved.
  const finishStep = useCallback(() => show(afterSave), [show]);

  /** Browser Back / Forward: the history entry's own position. */
  const restore = useCallback((position: string) => {
    show(() => parseNavigation(Object.fromEntries(new URLSearchParams(position))));
    if (position === WELCOME_POSITION) {
      setRuntime((current) => current.status === "ready" ? { ...current, welcome: true } : current);
    }
  }, [show]);

  const journeyMoves = useMemo<GuestJourneyMoves>(
    () => ({ navigate: show, finishStep, restore }),
    [finishStep, restore, show],
  );

  const previewClosed = useCallback(() => {
    releasePreview();
    if (claimRef.current.preview && claimRef.current.screen !== "reveal") show((claim) => ({ ...claim, preview: false }));
  }, [releasePreview, show]);

  const store = runtime.status === "ready" ? runtime.store : null;

  // UX-F (F09) — an older tab of the guest draft, once an account has taken
  // it: its page no longer shows it to whoever comes next.
  useEffect(() => {
    if (account !== null || store === null) return;
    const shown = () => {
      if (document.visibilityState === "visible") void store.isStillOpen().then((open) => open || reload());
    };
    document.addEventListener("visibilitychange", shown);
    window.addEventListener("pageshow", shown);
    return () => {
      document.removeEventListener("visibilitychange", shown);
      window.removeEventListener("pageshow", shown);
    };
  }, [account, reload, store]);
  const persist = useCallback<DraftSaveTransport>(async (content, expectedRevision) => {
    if (store === null) throw new GuestBuilderRuntimeError("unavailable");
    const transport = createGuestDraftSaveTransport({
      store,
      getDraft: () => {
        const current = draftRef.current;
        if (current === null) throw new GuestBuilderRuntimeError("unavailable");
        return current;
      },
      acceptDraft,
      now,
    });
    return transport(content, expectedRevision);
  }, [acceptDraft, now, store]);

  const loadPreview = useCallback(async () => {
    if (store === null) return { status: "unavailable" as const };
    // The previous opening is closed (or was never shown): its URLs go now.
    releasePreview();
    const result = await loadGuestPreview({ store, createObjectUrl, revokeObjectUrl });
    if (result.status === "ready") {
      if (!mountedRef.current) {
        result.session.release();
        return { status: "unavailable" as const };
      }
      previewSessionRef.current = result.session;
    }
    return toMemorialPreviewResult(result);
  }, [createObjectUrl, releasePreview, revokeObjectUrl, store]);

  /** QG 003 — the recovery action: reopens the Hero at `from` (marks only,
   * see `reopenGuestHeroFrom`), then shows the screen the draft now leads to. */
  const reopenHeroFrom = useCallback(async (from: GuestHeroStep) => {
    const current = draftRef.current;
    if (store === null || current === null) return;
    setRecovery("pending");
    try {
      const result = await reopenGuestHeroFrom({
        store,
        getDraft: () => {
          const draft = draftRef.current;
          if (draft === null) throw new GuestBuilderRuntimeError("unavailable");
          return draft;
        },
        acceptDraft,
        createId,
        now,
      }, from, current.revision);
      if (!mountedRef.current) return;
      if (result.status !== "saved") {
        setRecovery("failed");
        return;
      }
      setRecovery("idle");
      show(() => HOME);
    } catch {
      if (mountedRef.current) setRecovery("failed");
    }
  }, [acceptDraft, createId, now, show, store]);

  if (runtime.status === "loading") {
    // L7-B — never an empty page while the local draft is being read.
    if (!loadingSlow) return <BuilderOpening />;
    return (
      <GuestRecoveryScreen
        reason="loading_slow"
        language={fallbackLanguage()}
        title="guestRecovery.slowTitle"
        body="guestRecovery.slowBody"
        action="guestRecovery.retry"
        onAction={reload}
      />
    );
  }
  if (runtime.status === "error") {
    const blocked = runtime.reason === "blocked";
    return (
      <div data-guest-builder-error={runtime.reason}>
        <GuestRecoveryScreen
          reason={blocked ? "storage_blocked" : "storage_unavailable"}
          language={fallbackLanguage()}
          body={blocked ? "guestRecovery.blockedBody" : "guestRecovery.unavailableBody"}
          action="guestRecovery.retry"
          onAction={reload}
        />
      </div>
    );
  }

  const { draft, view, welcome } = runtime;
  // UX-F — a family that has its account: no word invites it to create one.
  const fromSpace = account !== null;
  // QG 003 — never an empty screen: a step that cannot render shows the
  // recovery screen, whose one action reopens the Hero where it can.
  const recover = (
    reason: "hero_photo_missing" | "hero_crop_missing" | "skin_variant_missing",
    from: GuestHeroStep,
  ) => (
    <GuestRecoveryScreen
      reason={reason}
      language={draft.language ?? fallbackLanguage()}
      progress={guestHeroStepProgress(draft)}
      body={reason === "hero_photo_missing"
        ? "guestRecovery.photoBody"
        : reason === "hero_crop_missing" ? "guestRecovery.cropBody" : "guestRecovery.variantBody"}
      action={reason === "hero_photo_missing"
        ? "guestRecovery.photoAction"
        : reason === "hero_crop_missing" ? "guestRecovery.cropAction" : "guestRecovery.variantAction"}
      onAction={() => void reopenHeroFrom(from)}
      pending={recovery === "pending"}
      failed={recovery === "failed"}
    />
  );
  const stage = resolveGuestBuilderStage(draft);
  const journeyOn = hasGuestJourney(draft);
  const shown = journeyOn ? shownScreen(draft, view) : null;
  // The authenticated rule: from T08 on, never on a Reveal (T08, A03).
  const previewAvailable =
    stage === "postRevealPending" && (welcome || (shown !== "reveal" && shown !== "announcementPreview"));
  const mediaOptions = (): GuestHeroMediaOptions => ({
    store: runtime.store,
    getDraft: () => {
      const current = draftRef.current;
      if (current === null) throw new GuestBuilderRuntimeError("unavailable");
      return current;
    },
    acceptDraft,
    createId,
    now,
  });

  // UX-H — the same studio as the authenticated Builder, over the local draft.
  const styleStudio: StyleStudioPort | null = !journeyOn || welcome ? null : {
    tributeKey: draft.draftId,
    offered: offeredArtisticIdentities(guestDraftSkin(draft), { ownerId: null }).map(({ id }) => id),
    stored: guestArtisticValues(draft),
    menu: isGuestHeroRevealComplete(draft) && shown !== "reveal",
    onDevice: true,
    async load() {
      const current = draftRef.current;
      const photo = current === null ? null : await loadGuestHeroPhoto(runtime.store, current);
      const read = current === null ? null : readHeroForEditing(current.content);
      if (current === null || photo === null || photo.crop == null || read === null || read.status !== "ready") return null;
      const photoUrl = createObjectUrl(photo.blob);
      return {
        stored: guestArtisticValues(current),
        revision: current.revision,
        // The guest photo lives beside the content: its id stands for the crops' photo.
        hero: read.hero,
        photoUrl,
        crops: { intemporel: photo.crop, epure: photo.cropsBySkin?.epure ?? null },
        release: () => revokeObjectUrl(photoUrl),
      };
    },
    async confirm(request, expectedRevision) {
      const result = await confirmGuestArtisticTrial(mediaOptions(), request, expectedRevision);
      const saved = draftRef.current;
      if (result.status !== "saved" || saved === null) return result;
      const heroPhoto = await loadGuestHeroPhoto(runtime.store, saved).catch(() => heroPhotoRef.current);
      heroPhotoRef.current = heroPhoto;
      // The screen stays; only what is stored under it is known again.
      setRuntime((current) => (current.status === "ready" ? { ...current, draft: saved, heroPhoto } : current));
      return result;
    },
  };

  const screenId = stage === "language" || stage === "welcome" ? stage : shown;
  const journey = journeyOn ? resolveGuestJourney(draft, view.revising, view.reviewingSection) : null;
  const screen = (() => {
    if (welcome) {
      return (
        <ResumeWelcome
          progress={guestHeroStepProgress(draft)}
          name={readHero(draft.content).displayName}
          ownerSpace={fromSpace}
        />
      );
    }
    switch (screenId) {
      case "language":
        return (
          <LanguageStep
            persist={async (language) => {
              const saved = await saveGuestDraftLanguage({
                store: runtime.store,
                getDraft: () => draftRef.current ?? draft,
                acceptDraft,
                now,
              }, language);
              if (saved.draft !== undefined) {
                draftRef.current = saved.draft;
                setRuntime({
                  status: "ready",
                  store: runtime.store,
                  draft: saved.draft,
                  heroPhoto: heroPhotoRef.current,
                  heroReadUrl: heroReadUrlRef.current,
                  view: resolveGuestNavigation(saved.draft, HOME),
                  welcome: false,
                });
              }
              return saved.response;
            }}
          />
        );
      case "welcome":
        return <WelcomeStep language={draft.language!} content={draft.content} persist={persist} />;
      case "identity":
        return <HeroIdentityStep language={draft.language!} content={draft.content} persist={persist} progress={guestHeroStepProgress(draft)} />;
      case "announcementChoice":
        return (
          <AnnouncementChoiceStep
            language={draft.language!}
            content={draft.content}
            persist={persist}
            progress={guestHeroStepProgress(draft)}
          />
        );
      case "phrase":
        return <HeroPhraseStep language={draft.language!} content={draft.content} persist={persist} progress={guestHeroStepProgress(draft)} />;
      case "photo":
        return (
          <HeroPhotoStep
            mode="local"
            language={draft.language!}
            content={draft.content}
            localMedia={{
              initialPhoto: runtime.heroPhoto,
              progress: guestHeroStepProgress(draft),
              async savePreparedPhoto(photo, expectedRevision) {
                const result = await savePreparedGuestHeroPhoto(mediaOptions(), photo, expectedRevision);
                if (result.status === "saved" && result.photo !== undefined) heroPhotoRef.current = result.photo;
                return result;
              },
              completePhoto: (expectedRevision) => completeGuestHeroPhoto(mediaOptions(), expectedRevision),
            }}
          />
        );
      case "crop":
        if (runtime.heroPhoto === null) return recover("hero_photo_missing", "T06");
        return (
          <HeroCropStep
            mode="local"
            language={draft.language!}
            content={draft.content}
            // 13-L2 — an anonymous visitor: the same server-side rule as a
            // signed-in family (Épure open to every family, PO 2026-12-15).
            collections={builderCollectionChoices(guestDraftSkin(draft), { ownerId: null })}
            localMedia={{
              photo: runtime.heroPhoto,
              progress: guestHeroStepProgress(draft),
              async saveCrop(crop, expectedRevision, cropsBySkin) {
                const result = await saveGuestHeroCrop(mediaOptions(), crop, expectedRevision, cropsBySkin);
                if (result.status === "saved" && heroPhotoRef.current !== null) {
                  heroPhotoRef.current = { ...heroPhotoRef.current, crop, ...(cropsBySkin === undefined ? {} : { cropsBySkin }) };
                }
                return result;
              },
              async completeCrop(crop, expectedRevision, cropsBySkin) {
                const result = await completeGuestHeroCrop(mediaOptions(), crop, expectedRevision, cropsBySkin);
                if (result.status === "saved" && heroPhotoRef.current !== null) {
                  heroPhotoRef.current = { ...heroPhotoRef.current, crop, ...(cropsBySkin === undefined ? {} : { cropsBySkin }) };
                }
                return result;
              },
              reopenPhoto: (expectedRevision) => reopenGuestHeroPhoto(mediaOptions(), expectedRevision),
            }}
          />
        );
      case "reveal":
        if (runtime.heroPhoto === null || runtime.heroReadUrl === null) return recover("hero_photo_missing", "T06");
        if (runtime.heroPhoto.crop == null) return recover("hero_crop_missing", "T07");
        return (
          <HeroRevealStep
            mode="local"
            language={draft.language!}
            content={draft.content}
            initialSkinVariant={draft.skinVariant ?? "light"}
            collections={collectionChoicesKeepingUniverse(guestDraftSkin(draft), draft.artisticUniverse, { ownerId: null })}
            initialSkin={guestDraftSkin(draft)}
            initialUniverse={draft.artisticUniverse}
            localMedia={{
              photo: { ...runtime.heroPhoto, crop: runtime.heroPhoto.crop, readUrl: runtime.heroReadUrl },
              progress: guestHeroStepProgress(draft),
              async completeReveal(skinVariant, expectedRevision, choice) {
                if (choice === undefined) return completeGuestHeroReveal(mediaOptions(), skinVariant, expectedRevision);
                const result = await completeGuestHeroReveal(mediaOptions(), skinVariant, expectedRevision, choice);
                if (result.status === "saved" && heroPhotoRef.current !== null && choice.cropsBySkin !== undefined) {
                  heroPhotoRef.current = { ...heroPhotoRef.current, cropsBySkin: choice.cropsBySkin };
                }
                return result;
              },
              reopenCrop: (expectedRevision) => reopenGuestHeroFrom(mediaOptions(), "T07", expectedRevision),
            }}
          />
        );
      case "announcementText":
        return (
          <DeathNoticeAnnouncementStep
            language={draft.language!}
            content={draft.content}
            persist={persist}
            progress={guestHeroStepProgress(draft)}
          />
        );
      case "announcementDetails":
        return (
          <DeathNoticePrecisionsStep
            language={draft.language!}
            content={draft.content}
            persist={persist}
            progress={guestHeroStepProgress(draft)}
          />
        );
      case "announcementPreview":
        if (draft.skinVariant === null) return recover("skin_variant_missing", "T08");
        return (
          <DeathNoticePreviewStep
            language={draft.language!}
            content={draft.content}
            skin={guestDraftSkin(draft)}
            skinVariant={shownAmbiance(guestDraftSkin(draft), draft.artisticUniverse, draft.skinVariant)}
            artisticUniverse={draft.artisticUniverse}
            persist={persist}
            progress={guestHeroStepProgress(draft)}
          />
        );
      case "ceremonyMoment":
        return (
          <CeremonyMomentStep
            language={draft.language!}
            content={draft.content}
            persist={persist}
            progress={guestHeroStepProgress(draft)}
          />
        );
      case "ceremonyDateTime":
        return (
          <CeremonyDateTimeStep
            language={draft.language!}
            content={draft.content}
            persist={persist}
            progress={guestHeroStepProgress(draft)}
          />
        );
      case "ceremonyVenue":
        return (
          <CeremonyVenueStep
            language={draft.language!}
            content={draft.content}
            persist={persist}
            progress={guestHeroStepProgress(draft)}
          />
        );
      case "ceremonyAddress":
        return (
          <CeremonyAddressStep
            language={draft.language!}
            content={draft.content}
            persist={persist}
            progress={guestHeroStepProgress(draft)}
          />
        );
      case "ceremonyProgramme":
        return (
          <CeremonyProgrammeStep
            language={draft.language!}
            content={draft.content}
            persist={persist}
            progress={guestHeroStepProgress(draft)}
          />
        );
      case "ceremonyNote":
        return (
          <CeremonyNoteStep
            language={draft.language!}
            content={draft.content}
            persist={persist}
            progress={guestHeroStepProgress(draft)}
          />
        );
      case "traditions":
        return (
          <TraditionsStep
            language={draft.language!}
            content={draft.content}
            skin={guestDraftSkin(draft)}
            persist={persist}
            progress={guestHeroStepProgress(draft)}
          />
        );
      case "personSheet":
        return (
          <PersonSheetStep
            language={draft.language!}
            content={draft.content}
            persist={persist}
            progress={guestHeroStepProgress(draft)}
          />
        );
      case "gallery":
        return (
          <GuestGalleryStepAdapter
            language={draft.language!}
            draft={draft}
            store={runtime.store}
            getDraft={() => draftRef.current ?? draft}
            acceptDraft={acceptDraft}
            createId={createId}
            now={now}
            progress={guestHeroStepProgress(draft)}
          />
        );
      case "contributions":
        // M7 — A15 : les trois choix vont dans le brouillon local, comme tout le parcours invité.
        return (
          <ContributionsStep
            language={draft.language!}
            content={draft.content}
            skinVariant={shownAmbiance(guestDraftSkin(draft), draft.artisticUniverse, draft.skinVariant ?? "light")}
            skin={guestDraftSkin(draft)}
            artisticUniverse={draft.artisticUniverse}
            persist={persist}
            progress={guestHeroStepProgress(draft)}
          />
        );
      case "video":
        // VID-06 — A16 : titres, durées et ordre dans le brouillon local ; les
        // fichiers restent dans la mémoire de la page, jamais envoyés.
        return <VideoStep language={draft.language!} content={draft.content} skin={guestDraftSkin(draft)} artisticUniverse={draft.artisticUniverse} persist={persist} progress={guestHeroStepProgress(draft)} />;
      case "music":
        // 07-MUSIQUE — A17 : la chanson se choisit une fois l'hommage enregistré.
        return <MusicStep language={draft.language!} content={draft.content} persist={persist} progress={guestHeroStepProgress(draft)} />;
      default:
        // Every built step is behind the family: the existing pause, with
        // « Mon parcours » and « Voir l'aperçu » (QG 005-B). Account and
        // publication stages remain outside QG 003.
        return (
          <div data-guest-builder-pending="post-reveal">
            <GuidedFlowPause language={draft.language!} progress={guestHeroStepProgress(draft)} ownerSpace={fromSpace} />
          </div>
        );
    }
  })();

  if (stage === "language") {
    return (
      <BuilderStepCompletionProvider finishStep={finishStep}>
        {fromSpace ? <OwnerSpaceProvider language={fallbackLanguage()}>{screen}</OwnerSpaceProvider> : screen}
      </BuilderStepCompletionProvider>
    );
  }

  // Keyed like the route's revised screens (`revision-<id>`): a revised
  // screen always mounts fresh from the saved draft, and the host closes an
  // open Preview when the screen changes.
  const screenKey = welcome ? "resume" : `${view.revising !== null ? "revision-" : ""}${screenId ?? "pause"}`;
  const keyedScreen = isValidElement(screen) ? cloneElement(screen, { key: screenKey }) : screen;

  // The host renders the draft conflict notice inside its Builder wrapper.
  return (
    <DraftRevisionProvider initialRevision={draft.revision} initialContent={draft.content}>
      <BuilderStepCompletionProvider finishStep={finishStep}>
        <BuilderPreviewHost
          available={previewAvailable}
          language={draft.language}
          loadPreview={loadPreview}
          onClosed={previewClosed}
          signInHref={draft.language !== null ? durableSaveHref(draft.language, fromSpace) : undefined}
          signedInFamily={fromSpace}
          style={styleStudio}
          ownerSpace={fromSpace}
          openOnArrival={view.claim.preview && view.revising !== "reveal" && previewAvailable}
          localJourney={journey !== null && draft.language !== null
            ? (content) => (
                <GuestJourneyProvider
                  language={draft.language!}
                  snapshot={{
                    ...journey,
                    states: resolveGuestStepStates(draft),
                    ambianceChoice: offersStoredAmbianceChoice(guestDraftSkin(draft), draft.artisticUniverse),
                    stage: journey.current === null ? "finished" : "preparing",
                    review: view.claim.intent === "review",
                    navigation: { claim: view.claim, previous: view.previous, next: view.next },
                  }}
                  skinVariant={draft.skinVariant === null ? null : shownAmbiance(guestDraftSkin(draft), draft.artisticUniverse, draft.skinVariant)}
                  collections={collectionChoicesKeepingUniverse(guestDraftSkin(draft), draft.artisticUniverse, { ownerId: null })}
                  returnToPreview={view.claim.preview && view.revising === "reveal"}
                  position={welcome ? WELCOME_POSITION : serializeNavigation(pinNavigation(view.claim, journey.current))}
                  moves={journeyMoves}
                  lastStep={welcome ? runtime.lastStep : null}
                >
                  {content}
                </GuestJourneyProvider>
              )
            : undefined}
          // QG 008 Lot 2 — the durable save, offered from the first
          // question after the language (never before: nothing to save).
          footer={draft.language !== null ? <GuestDurableSaveEntry language={draft.language} fromSpace={fromSpace} /> : null}
        >
          {keyedScreen}
        </BuilderPreviewHost>
      </BuilderStepCompletionProvider>
    </DraftRevisionProvider>
  );
}
