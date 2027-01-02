"use client";

import { OwnerSpaceProvider } from "../owner-space";
import { SpaceEntry } from "../SpaceEntry";
import {
  createContext,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Language } from "@/config/languages";
import { MemorialEnding } from "@/components/memorial/ending/MemorialEnding";
import { MemorialMusic } from "@/components/memorial/music/MemorialMusic";
import { COLLECTION_CARDS } from "@/components/builder/collection-cards";
import { artisticIdentity } from "@/config/artistic-catalogue";
import { isCollectionId, offersAmbianceChoice, type CollectionId, type SkinVariant } from "@/config/skins";
import type { PreviewPublication, PublishFromPreview } from "@/lib/memorial/publication-preview-types";
import type { FamilyStartResult, PartnerCodeActions, PresentedQuote } from "@/lib/commerce/family/family-commerce-types";
import { GuestInvitation } from "./GuestInvitation";
import { PreviewPublicationPanel } from "./PreviewPublicationPanel";
import { describePublicationRecap } from "@/lib/memorial/publication-recap";
import { heroPhotoPath } from "./hero-photo-path";
import type { AssembledMemorial } from "@/lib/memorial/assembly/assemble-memorial";
import { LoadedPhotos } from "@/lib/memorial/assembly/loaded-photos";
import { translate } from "@/lib/i18n/translate";
import { createPreviewFlushRegistry, PreviewFlushRegistryContext } from "@/lib/builder/preview-flush-registry";
import { createPreviewOverlay, PreviewOverlayContext } from "@/lib/builder/preview-overlay";
import { PendingActionLabel } from "@/components/builder/PendingActionLabel";
import { MemorialAssembly } from "@/components/memorial/assembly/MemorialAssembly";
import { AlbumLotProvider } from "@/components/memorial/gallery/album-lots";
import type { AlbumLotLoader } from "@/lib/memorial/gallery/album-lot-types";
import { OfferingsPreviewProvider } from "@/components/memorial/symbolic-offerings/v1/offerings-preview";
import { VideoPreviewProvider } from "@/components/memorial/video/video-preview-host";
import type { VideoHostingLoad } from "@/lib/memorial/video/hosting/hosted-video-types";
import type { JourneySnapshot } from "@/lib/builder/guided-flow/journey";
import { RouteJourneyProvider } from "@/components/builder/journey/journey-context";
import { AdoptCollectionLink, ChangeAmbianceLink } from "@/components/builder/journey/JourneyEntry";
import type { SectionVisibilityEntry } from "@/lib/memorial/visibility-entries";
import type { MemorialContent } from "@/types/memorial";
import { WaitingLine } from "@/components/feedback/WaitingLine";
import { PreviewLoading } from "./PreviewLoading";
import { DraftRevisionProvider } from "@/lib/builder/draft-revision";
import type { DraftSaveResponse } from "@/lib/builder/draft-revision";
import { useDocumentLanguage } from "@/components/builder/BuilderDocument";
import { DraftConflictNotice } from "@/components/builder/DraftConflictNotice";
import { TributeScope } from "../TributeScope";
import { StyleStudio } from "../style/StyleStudio";
import type { StyleStudioPort } from "../style/style-studio-context";
import styles from "./BuilderPreviewHost.module.css";
import type { PreviewContributions } from "@/lib/memorial/contributions/preview-contributions";
import { PreviewRealContributions } from "@/components/memorial/contributions/PreviewRealContributions";

/**
 * Étape 3 — the real Preview, hosted once around every Builder screen
 * (`app/builder/[memorialId]/page.tsx`), never inside a Guided Flow step.
 *
 * Preview = the real Memorial being created, full screen, built by the
 * one assembler (`assembleMemorial` + the Owner/draft media resolver,
 * server-side in `preview-actions.ts`) and drawn by `MemorialAssembly`.
 * No demo data, no second rendering system, no split (Mission 026's
 * `BuilderPreviewLayout` is abandoned and left untouched).
 *
 * ## The Builder stays mounted
 *
 * The current screen is always rendered inside the same wrapper, locked
 * or not, open or not — only its `hidden` attribute changes. It is
 * never unmounted by the Preview, so its local state, its autosave and
 * the values in its fields are exactly as the family left them. The
 * Preview itself triggers no navigation and no `router.refresh()`: its
 * server action only reads, so the route is never re-rendered. The one
 * exception is explicit and not the host's own: « Changer l'ambiance »
 * (correction Light / Dark), which opens T08 for revision through the
 * journey (`ChangeAmbianceLink`, same guard and drained autosave as
 * « Revoir ») — the Preview then closes on the screen the route brings.
 * The host stays mounted across those `?etape=` navigations (same page,
 * new search params), so « the screen the route brings » is read from
 * the screen's identity — its component, its key and the screen under
 * revision — never from the component alone. T08 opened from the
 * Preview leads back to it: the route arrives with `openOnArrival` and
 * the Preview opens again, with the new ambiance (recette Builder V1).
 *
 * ## Opening — in this order, nothing skipped
 *
 * 1. drain the current step's autosave (`flushAll`); on failure, stay in
 *    the Builder — the step's own `AutosaveIndicator` already shows the
 *    error and its "Réessayer";
 * 2. `loadPreview()` re-reads the SAVED draft server-side and assembles
 *    it (the client never sends content);
 * 3. `ready` → open full screen; anything else → stay in the Builder
 *    and show `preview.unavailable` (never a false or empty Memorial) —
 *    or, for `hero_photo_required` (QG 008 Lot 3, E1), say that the main
 *    photo is needed to publish, that the draft stays saved, and link to
 *    the photo screen.
 *
 * Every opening repeats all three steps — no cached assembly, so every
 * opening is authorised again and resolves a fresh signed URL for the Hero
 * photo. COR-01: a photograph this page has already downloaded keeps its
 * still-valid address (`LoadedPhotos`) — same file, not downloaded twice.
 *
 * ## Accessibility
 *
 * Real buttons; `aria-busy` while loading; focus moves to "Revenir à la
 * création" on opening and back to "Voir l'aperçu" on return; Escape
 * closes; the hidden Builder leaves the accessibility tree. The window
 * scroll position of the Builder is restored on return.
 */

export type MemorialPreviewResult =
  /**
   * QG 008 Lot 3 — `publication` is present only for the authenticated
   * Builder's server Preview: what « Publier » would publish. The guest
   * Builder and the development pilots never carry it.
   */
  /** 13-L6 R11 — `contributions`: the memorial's REAL published contributions,
   * read by the public reader, for a memorial already published. Absent:
   * never published, the contributions rubrique shows its M7 demonstration. */
  | { status: "ready"; assembled: AssembledMemorial; publication?: PreviewPublication; contributions?: PreviewContributions }
  | { status: "unavailable" }
  | { status: "locked" }
  /** QG 008 Lot 3 (E1) — the authenticated Builder's server Preview: the
   * main photo is missing or not ready, so nothing can be shown or
   * published. The draft itself is untouched and stays saved. */
  | { status: "hero_photo_required" };

export interface BuilderPreviewHostProps {
  /** Decided server-side by the page: T08 done (`isPreviewUnlocked`),
   * a Hero renderer exists for the memorial's skin, and the current
   * screen is not a Reveal. `false` → no control, no Preview, nothing
   * reserved. */
  available: boolean;
  /** `null` only before T01 — `available` is then always `false`. */
  language: Language | null;
  /** The bound `loadMemorialPreviewAction` for the authorized memorial.
   * QG 008 Lot 3 — an optional gallery choice reloads the Preview for it
   * (hosts that publish nothing simply ignore it). */
  loadPreview: (requestedSelection?: string[]) => Promise<MemorialPreviewResult>;
  /** QG 008 Lot 3 — the bound `publishFromPreviewAction`. Passed ONLY by
   * the authenticated Builder page: without it, no « Publier » exists. */
  publish?: PublishFromPreview;
  /** Chef 10, 10-C.1-C — the bound `startCompleteCheckoutAction`, passed
   * ONLY by the authenticated Builder page, next to `publish`. */
  startCompleteCheckout?: (presented: PresentedQuote | null) => Promise<FamilyStartResult>;
  /** INFLUENCE-01 — the partner-code actions bound to the same tribute. */
  partnerCode?: PartnerCodeActions;
  /** Link to key conversion for the same authorized tribute. */
  keyConversionHref?: string;
  /** UX-D3 — the guest Builder only: where the family signs in to publish. */
  signInHref?: string;
  /** UX-F — that family comes from its own space: it saves, it does not sign in. */
  signedInFamily?: boolean;
  /** UX-G — a signed-in family: « Mon espace » in the header and in the
   * Preview's bar. Absent for the guest, who has no family space. */
  ownerSpace?: boolean;
  /** Revision read with the draft rendered by this route. Required by the
   * real Builder; omitted only by isolated host tests. */
  draftRevision?: number;
  draftContent?: MemorialContent;
  /** B03 — « Mon parcours » for this screen, computed server-side from
   * the content it renders (`resolveJourney`), and the route's own path
   * built from the authorized memorial id. `null`/absent → no journey
   * (T01, the Welcome): the entry renders nothing and steps keep their
   * plain `router.refresh()`. `skinVariant` is the persisted ambiance
   * « Mon parcours » shows on T08's row. */
  journey?: {
    snapshot: JourneySnapshot;
    builderPath: string;
    skinVariant?: SkinVariant | null;
    /** 13-L2-D — the collections offered, decided server-side. */
    collections?: readonly CollectionId[];
    /** « Gérer les rubriques visibles » (rows + bound save action). */
    visibility?: {
      sections: SectionVisibilityEntry[];
      save: (sectionId: string, visible: boolean, expectedRevision: number) => Promise<DraftSaveResponse>;
    } | null;
    /** The revised screen was opened from the Preview: it leads back to it. */
    returnToPreview?: boolean;
    /** UX-G — the return welcome is shown: « Continuer » reads the last step. */
    welcome?: boolean;
  } | null;
  /** Recette Builder V1 — the route was reached from T08 opened from the
   * Preview (`?apercu=1`, validated by the page): the Preview opens again
   * on arrival, through the same three steps as « Voir l'aperçu ». */
  openOnArrival?: boolean;
  /** 13-L2-E — « Voir avec l'autre collection »: a bound, read-only
   * `loadMemorialComparisonAction`, handed only when the server offers
   * other collections (one entry each). Empty → no comparison. */
  comparisons?: readonly { collection: CollectionId; load: () => Promise<MemorialPreviewResult> }[];
  /** QG 003 — called once each time an open Preview closes (« Revenir à
   * la création », Escape, or another screen arriving). The guest Builder
   * revokes the opening's local `blob:` URLs here. */
  onClosed?: () => void;
  /** QG 005-B — « Mon parcours » for a host whose navigation is not
   * route-driven (the guest Builder): its own `JourneyContext` provider,
   * rendered exactly where the route's `RouteJourneyProvider` is — inside
   * this host's flush registry, so the journey drains the step's autosave
   * before moving. Ignored when `journey` is set. */
  localJourney?: (content: ReactNode) => ReactNode;
  /** QG 008 Lot 2 — optional content shown under the current screen, in
   * the same Builder wrapper (hidden while the Preview is open) and inside
   * this host's flush registry. Never part of `children`, whose single
   * element identifies the current screen. */
  footer?: ReactNode;
  /** VID-08 — the bound `loadVideoHostingAction` (authenticated Builder
   * only): the family's hosted videos, with owner-only signed playback, for
   * the video rubrique of the Preview. Absent (guest): the Preview plays
   * only the files still on this device. */
  videoHosting?: () => Promise<VideoHostingLoad>;
  /** 10-B3-B — the bound `loadOwnerAlbumLotAction` (authenticated Builder):
   * later lots of the Preview's Album, signed on approach. Absent (guest):
   * the Preview's photographs are all local. */
  albumLots?: AlbumLotLoader;
  /** 07-MUSIQUE-C — the family's private listening address (authenticated
   * Builder only): session and ownership are checked again on every read, and
   * it always serves the song saved in the DRAFT. Absent (guest): no song. */
  songAddress?: string;
  /** UX-H — the gallery of universes, the trial and « Mon style » over this
   * screen. Absent: this host offers no choice of style. */
  style?: StyleStudioPort | null;
  /** The current Builder screen. */
  children: ReactNode;
}

export interface PreviewEntryState {
  language: Language;
  busy: boolean;
  unavailable: boolean;
  /** QG 008 Lot 3 (E1) — the last opening found no usable main photo. */
  heroPhotoRequired?: boolean;
  /** Where « Ajouter la photo principale » leads (`null` without a route). */
  heroPhotoPath?: string | null;
  open: () => void;
  /** UX-F — what the opening under way was asked for. */
  opening?: "preview" | "publish";
  /** UX-F — « Publier » outside the Preview: straight to its publication,
   * or (guest) the way to sign in. Absent: this host publishes nothing. */
  publication?: { start: () => void } | { signInHref: string; signedIn: boolean };
  /** Everything has just been published from here; the route has not re-read it. */
  publishedNow?: boolean;
  /** Callback ref for the "Voir l'aperçu" button (focus on return). */
  registerButton: (button: HTMLButtonElement | null) => void;
}

/** Read by `PreviewEntry` (rendered inside `BuilderScreen`). `null`
 * whenever the Preview is not available — the control then renders
 * nothing. */
export const PreviewEntryContext = createContext<PreviewEntryState | null>(null);

type Phase = "closed" | "loading" | "open";

export function BuilderPreviewHost({
  available,
  language,
  loadPreview,
  publish,
  startCompleteCheckout,
  partnerCode,
  keyConversionHref,
  signInHref,
  signedInFamily = false,
  ownerSpace = false,
  draftRevision,
  draftContent,
  journey = null,
  openOnArrival = false,
  comparisons = [],
  onClosed,
  localJourney,
  footer = null,
  albumLots,
  videoHosting,
  songAddress,
  style = null,
  children,
}: BuilderPreviewHostProps) {
  useDocumentLanguage(language);
  const [registry] = useState(createPreviewFlushRegistry);
  const [phase, setPhase] = useState<Phase>("closed");
  const [loadedPhotos] = useState(() => new LoadedPhotos());
  const [assembled, setAssembled] = useState<AssembledMemorial | null>(null);
  const [publication, setPublication] = useState<PreviewPublication | null>(null);
  // 13-L6 R11 — the real published contributions of each assembly shown.
  const [contributions, setContributions] = useState<PreviewContributions | null>(null);
  const [comparedContributions, setComparedContributions] = useState<PreviewContributions | null>(null);
  // 13-L2-E — the other collection's assembly, shown in place of the
  // family's own while comparing. Local state only: nothing is saved, the
  // publication panel is withdrawn, closing the Preview forgets it.
  const [compared, setCompared] = useState<AssembledMemorial | null>(null);
  const [comparing, setComparing] = useState<CollectionId | null>(null);
  const [comparedCollection, setComparedCollection] = useState<CollectionId | null>(null);
  const [compareFailed, setCompareFailed] = useState(false);
  const [collectionsOpen, setCollectionsOpen] = useState(false);
  const collectionsId = useId();
  // Never folded over another collection than the family's own.
  const collectionsShown = collectionsOpen || compared !== null;
  // The screen (component type) on which the last attempt came back
  // unavailable: the host survives `router.refresh()`, so the alert must
  // not follow the family onto the next Guided Flow screen.
  const [unavailableOn, setUnavailableOn] = useState<{
    screen: unknown;
    reason: "unavailable" | "hero_photo_required";
  } | null>(null);
  const screen = isValidElement(children) ? children.type : null;
  const refusedHere = unavailableOn !== null && unavailableOn.screen === screen;
  const unavailable = refusedHere && unavailableOn.reason === "unavailable";
  const heroPhotoRequired = refusedHere && unavailableOn.reason === "hero_photo_required";
  // What « another screen » means for this host, which outlives `?etape=` navigations.
  const screenKey = isValidElement(children) ? children.key : null;
  const revising = journey?.snapshot.revising ?? null;

  // UX-F — the Preview opened to publish at once, and what was last published here.
  const [direct, setDirect] = useState(false);
  const directOpener = useRef<HTMLElement | null>(null);
  const [publishedAt, setPublishedAt] = useState<{ revision: number | undefined } | null>(null);
  const publishedNow = publishedAt !== null && publishedAt.revision === draftRevision;

  const entryButtonRef = useRef<HTMLButtonElement | null>(null);
  const setEntryButton = useCallback((button: HTMLButtonElement | null) => {
    entryButtonRef.current = button;
  }, []);
  const backButtonRef = useRef<HTMLButtonElement | null>(null);
  const builderRef = useRef<HTMLDivElement | null>(null);
  // 07-MUSIQUE-C — the music command sits right under the bar, whatever its height.
  const [barHeight, setBarHeight] = useState(0);
  const measureBar = useCallback((bar: HTMLDivElement | null) => {
    if (bar === null) return;
    const read = () => setBarHeight(bar.offsetHeight);
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);
  const builderScrollY = useRef(0);
  const previousPhase = useRef<Phase>("closed");
  const busy = useRef(false);
  const onClosedRef = useRef(onClosed);
  useEffect(() => {
    onClosedRef.current = onClosed;
  }, [onClosed]);

  const open = useCallback(async (toPublish = false) => {
    if (busy.current || !available) return;
    busy.current = true;
    const active = document.activeElement;
    directOpener.current = toPublish && active instanceof HTMLElement && active !== document.body ? active : null;
    setDirect(toPublish);
    setPhase("loading");
    setUnavailableOn(null);

    try {
      // 1. Drain the autosave first — never read a draft that may be stale.
      try {
        await registry.flushAll();
      } catch {
        setPhase("closed");
        return;
      }

      // 2. Only then read + assemble the saved draft, server-side.
      let result: MemorialPreviewResult;
      try {
        result = await loadPreview();
      } catch {
        result = { status: "unavailable" };
      }

      if (result.status !== "ready" || result.assembled.status !== "assembled") {
        setUnavailableOn({
          screen,
          reason: result.status === "hero_photo_required" ? "hero_photo_required" : "unavailable",
        });
        setPhase("closed");
        return;
      }

      // The hidden workshop falls silent: the tribute has its own music and videos.
      for (const media of builderRef.current?.querySelectorAll<HTMLMediaElement>("audio, video") ?? []) media.pause();
      builderScrollY.current = window.scrollY;
      setAssembled(loadedPhotos.reuse(result.assembled));
      setPublication(result.publication ?? null);
      setContributions(result.contributions ?? null);
      setPhase("open");
    } finally {
      busy.current = false;
    }
  }, [available, loadPreview, loadedPhotos, registry, screen]);

  const close = useCallback(() => {
    setAssembled(null);
    setPublication(null);
    setContributions(null);
    setCompared(null);
    setComparedContributions(null);
    setCompareFailed(false);
    setCollectionsOpen(false);
    setPhase("closed");
  }, []);

  const compare = useCallback(async ({ collection, load }: (typeof comparisons)[number]) => {
    setComparing(collection);
    setCompareFailed(false);
    let result: MemorialPreviewResult;
    try {
      result = await load();
    } catch {
      result = { status: "unavailable" };
    }
    setComparing(null);
    if (result.status !== "ready" || result.assembled.status !== "assembled") {
      setCompareFailed(true);
      return;
    }
    window.scrollTo(0, 0);
    setComparedContributions(result.contributions ?? null);
    setComparedCollection(collection);
    setCompared(loadedPhotos.reuse(result.assembled));
  }, [loadedPhotos]);

  // QG 008 Lot 3 — the gallery choice (or an outdated Preview) re-reads the
  // Preview server-side, so what is shown is always what would be published.
  const reload = useCallback(
    async (requestedSelection?: string[]) => {
      let result: MemorialPreviewResult;
      try {
        result = await loadPreview(requestedSelection);
      } catch {
        return false;
      }
      if (result.status !== "ready" || result.assembled.status !== "assembled") return false;
      setAssembled(loadedPhotos.reuse(result.assembled));
      setPublication(result.publication ?? null);
      setContributions(result.contributions ?? null);
      return true;
    },
    [loadPreview, loadedPhotos],
  );

  // Focus and scroll follow the open/closed transitions only.
  useEffect(() => {
    const previous = previousPhase.current;
    previousPhase.current = phase;
    if (phase === "open" && previous !== "open") {
      window.scrollTo(0, 0);
      backButtonRef.current?.focus();
    } else if (phase === "closed" && previous === "open") {
      window.scrollTo(0, builderScrollY.current);
      const opener = directOpener.current;
      (opener?.isConnected ? opener : entryButtonRef.current)?.focus();
      onClosedRef.current?.();
    }
  }, [phase]);

  // « Changer l'ambiance » (in the Preview's bar) navigates to T08 opened
  // for revision: once the route brings that other screen, the Preview
  // closes on it, at the top of the page — never left covering it, and
  // never closed early on the screen the family is leaving.
  const shownScreen = useRef({ screen, screenKey, revising });
  useEffect(() => {
    const shown = shownScreen.current;
    if (shown.screen === screen && shown.screenKey === screenKey && shown.revising === revising) return;
    shownScreen.current = { screen, screenKey, revising };
    builderScrollY.current = 0;
    setAssembled(null);
    setCompared(null);
    setCollectionsOpen(false);
    setPhase("closed");
  }, [screen, screenKey, revising]);

  // Back from T08 opened from the Preview: the Preview opens again, once per arrival.
  const reopened = useRef(false);
  useEffect(() => {
    if (!openOnArrival) {
      reopened.current = false;
      return;
    }
    if (reopened.current || !available || language === null) return;
    reopened.current = true;
    void open();
  }, [openOnArrival, available, language, open]);

  // The browser's Back closes an open Preview (use-history-guard.ts).
  const [overlay] = useState(createPreviewOverlay);
  useEffect(() => (phase === "open" ? overlay.opened(close) : undefined), [phase, close, overlay]);

  useEffect(() => {
    if (phase !== "open") return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") close();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [phase, close]);

  const publishes = publish !== undefined;
  const publishHere: PublishFromPreview = async (...confirmation) => {
    const outcome = await publish!(...confirmation);
    if (outcome === "published" || outcome === "already_published" || outcome === "republished") setPublishedAt({ revision: draftRevision });
    return outcome;
  };

  const entry = useMemo<PreviewEntryState | null>(
    () =>
      available && language !== null
        ? {
            language,
            busy: phase === "loading",
            unavailable,
            heroPhotoRequired,
            heroPhotoPath: heroPhotoPath(journey?.builderPath ?? null),
            open: () => void open(),
            opening: direct ? "publish" : "preview",
            publication: publishes ? { start: () => void open(true) } : signInHref !== undefined ? { signInHref, signedIn: signedInFamily } : undefined,
            publishedNow,
            registerButton: setEntryButton,
          }
        : null,
    [available, language, phase, unavailable, heroPhotoRequired, journey?.builderPath, open, setEntryButton, direct, publishes, signInHref, signedInFamily, publishedNow],
  );

  const isOpen = phase === "open" && assembled !== null && language !== null;
  const shown = compared ?? assembled;

  // 05-R1 — what the publication confirmation says, derived from the Preview
  // the server assembled (display only; nothing here is sent on « Confirmer »).
  const visibilitySections = journey?.visibility?.sections ?? null;
  const recap = useMemo(
    () =>
      assembled !== null && publication !== null
        ? describePublicationRecap({ assembled, publication, visibility: visibilitySections })
        : null,
    [assembled, publication, visibilitySections],
  );

  const content = (
    <>
      {/* Always this same wrapper — the Builder is hidden, never unmounted. */}
      <div ref={builderRef} hidden={isOpen} data-builder-screen="" lang={language ?? undefined}>
        <StyleStudio language={language} port={style} screenId={`${screenKey ?? ""}/${revising ?? journey?.snapshot.current ?? ""}`}>
          <DraftConflictNotice language={language} />
          {children}
          {footer}
        </StyleStudio>
      </div>
      {phase === "loading" && language !== null && <PreviewLoading language={language} />}
      {isOpen && (
        <main
          className={styles.preview}
          data-memorial-preview=""
          lang={language}
          onLoadCapture={(event) => event.target instanceof HTMLImageElement && loadedPhotos.note(event.target.currentSrc)}
        >
          {/* 07-MUSIQUE-C — the visitor's own player, on the song the server has
              just confirmed for this draft, free or Premium (a free tribute
              publishes none). Never counted, never public. */}
          {songAddress !== undefined && publication?.music !== undefined && shown !== null && (
            <MemorialMusic src={songAddress} language={language} skinVariant={shown.skinVariant} identity={shown.artisticIdentity} below={barHeight} />
          )}
          <div ref={measureBar} className={styles.bar}>
            <div className={styles.commands}>
              <button
                ref={backButtonRef}
                type="button"
                className={styles.back}
                aria-label={translate(language, "preview.backToCreation")}
                onClick={close}
              >
                <BackPicto />
                {translate(language, "preview.back")}
              </button>
              {comparisons.length > 0 ? (
                <button
                  type="button"
                  className={styles.back}
                  aria-expanded={collectionsShown}
                  aria-controls={collectionsId}
                  onClick={() => setCollectionsOpen(!collectionsShown)}
                >
                  {translate(language, "preview.collection")}
                </button>
              ) : (
                <ChangeAmbianceLink className={styles.back} kind="collection" />
              )}
              {/* UX-B — only when the family's own collection, shown, ships several. */}
              {compared === null && (assembled.artisticIdentity === undefined
                ? offersAmbianceChoice(assembled.skin)
                : artisticIdentity(assembled.artisticIdentity).ambiances.length > 1) && (
                <ChangeAmbianceLink className={styles.back} kind="ambiance" />
              )}
              <SpaceEntry place="bar" />
            </div>
            {comparisons.length > 0 && collectionsShown && (
              <div
                id={collectionsId}
                role="group"
                aria-label={translate(language, "preview.collection")}
                className={styles.collections}
              >
                {isCollectionId(assembled.skin) && (
                  <button
                    type="button"
                    className={styles.collection}
                    aria-pressed={compared === null}
                    onClick={() => setCompared(null)}
                  >
                    {translate(language, COLLECTION_CARDS[assembled.skin].name)}
                  </button>
                )}
                {comparisons.map((entry) => (
                  <button
                    key={entry.collection}
                    type="button"
                    className={styles.collection}
                    aria-pressed={compared !== null && comparedCollection === entry.collection}
                    disabled={comparing !== null}
                    aria-busy={comparing === entry.collection || undefined}
                    onClick={() => void compare(entry)}
                  >
                    {/* 13-L6 R12 — retour visible immédiat, tenu jusqu'à la fin réelle. */}
                    <PendingActionLabel pending={comparing === entry.collection} pendingLabel={translate(language, "common.pleaseWait")}>
                      {translate(language, COLLECTION_CARDS[entry.collection].name)}
                    </PendingActionLabel>
                  </button>
                ))}
                {compared !== null && (
                  <>
                    <AdoptCollectionLink className={styles.primaryAction} collection={comparedCollection ?? undefined} />
                    <p role="status" className={styles.compareNotice} data-preview-comparison="">
                      {translate(language, "preview.compareNotice")}
                    </p>
                  </>
                )}
                {compareFailed && (
                  <p role="alert" className={styles.compareNotice}>
                    {translate(language, "errors.generic")}
                  </p>
                )}
              </div>
            )}
            {comparing !== null && <WaitingLine className={styles.barLine} />}
          </div>
          <TributeScope className={styles.tribute}>
            {/* M3 — the one place Offrandes symboliques exist: free tries,
                simulated server response, nothing recorded. */}
            <OfferingsPreviewProvider>
              {/* VID-08 — what the video rubrique can really play here: local
                  files of this session, or the family's hosted videos. */}
              <VideoPreviewProvider load={videoHosting}>
                <PreviewRealContributions contributions={compared !== null ? comparedContributions : contributions}>
                  {albumLots ? (
                    <AlbumLotProvider load={albumLots}>
                      <MemorialAssembly assembled={compared ?? assembled} />
                    </AlbumLotProvider>
                  ) : (
                    <MemorialAssembly assembled={compared ?? assembled} />
                  )}
                </PreviewRealContributions>
              </VideoPreviewProvider>
            </OfferingsPreviewProvider>
            {/* 07-MUSIQUE-C — the tribute ends here as it will for a visitor; nothing to report on a private song. */}
            {shown !== null && (
              <MemorialEnding after={shown.sections.at(-1)?.sectionId ?? "hero"} language={language} skin={shown.skin} skinVariant={shown.skinVariant} identity={shown.artisticIdentity} />
            )}
          </TributeScope>
          {/* VID-15 — décision PO : l'aperçu commence par le Hero. « Publier »
              vient APRÈS l'hommage (UX-D3 : panneau flottant, à sa fin) ; le choix des six photos d'un hommage
              gratuit se fait dans sa confirmation, jamais au-dessus du Hero. */}
          {publish !== undefined && publication !== null && recap !== null && (
            <PreviewPublicationPanel
              language={language}
              publication={publication}
              recap={recap}
              publish={publishHere}
              direct={direct}
              reload={reload}
              builderPath={journey?.builderPath ?? null}
              onBackToCreation={close}
              startCompleteCheckout={startCompleteCheckout}
              partnerCode={partnerCode}
              keyConversionHref={keyConversionHref}
              suspended={compared !== null}
            />
          )}
          {publish === undefined && signInHref !== undefined && (
            <GuestInvitation language={language} ambiance="dark" signInHref={signInHref} signedIn={signedInFamily} suspended={compared !== null} />
          )}
        </main>
      )}
    </>
  );

  const hosted = (
    <PreviewOverlayContext.Provider value={overlay}>
    <PreviewFlushRegistryContext.Provider value={registry}>
      <PreviewEntryContext.Provider value={entry}>
        {journey !== null && language !== null ? (
          <RouteJourneyProvider
            language={language}
            snapshot={journey.snapshot}
            skinVariant={journey.skinVariant ?? null}
            collections={journey.collections}
            visibility={journey.visibility ?? null}
            builderPath={journey.builderPath}
            returnToPreview={journey.returnToPreview ?? false}
            welcome={journey.welcome ?? false}
          >
            {content}
          </RouteJourneyProvider>
        ) : localJourney !== undefined ? (
          localJourney(content)
        ) : (
          content
        )}
      </PreviewEntryContext.Provider>
    </PreviewFlushRegistryContext.Provider>
    </PreviewOverlayContext.Provider>
  );

  const housed = ownerSpace ? <OwnerSpaceProvider language={language ?? "fr"}>{hosted}</OwnerSpaceProvider> : hosted;

  return draftRevision === undefined || draftContent === undefined ? (
    housed
  ) : (
    <DraftRevisionProvider initialRevision={draftRevision} initialContent={draftContent}>
      {housed}
    </DraftRevisionProvider>
  );
}

/** 13-L6 R01 — discreet « back » chevron of the bar's return actions. */
function BackPicto() {
  return (
    <svg className={styles.picto} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M14.5 5.5 8 12l6.5 6.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
