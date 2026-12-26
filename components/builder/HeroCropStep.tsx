"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useStepDetour, useStepDone } from "./journey/journey-context";
import type { Language } from "@/config/languages";
import { COLLECTIONS, DEFAULT_COLLECTION, type CollectionId } from "@/config/skins";
import type { MemorialContent } from "@/types/memorial";
import type { Media } from "@/types/media";
import type { HeroCrop, HeroCropsBySkin } from "@/types/hero";
import { translate, translateWith } from "@/lib/i18n/translate";
import type { TranslationKey } from "@/lib/i18n/keys";
import { useAutosave } from "@/lib/builder/use-autosave";
import {
  useDraftRevisionCoordinator,
  useRevisionedDraftPersist,
  type DraftSaveTransport,
} from "@/lib/builder/draft-revision";
import type { LocalHeroCropPort } from "@/lib/media/local-photo";
import {
  commitPageD,
  heroStepProgress,
  readHeroForEditing,
  reopenPageC,
  writeHeroCollectionCrop,
} from "@/lib/builder/guided-flow/hero-step";
import {
  EPURE_DEFAULT_HERO_CROP,
  HERO_CROP_MAX_ZOOM,
  HERO_CROP_PROFILES,
  HERO_EPURE_DESKTOP_VISIBLE_SHARE,
  NEUTRAL_HERO_CROP,
  clampHeroCropZoom,
  isHeroCropUnderfilled,
  minHeroCropZoom,
  panHeroCrop,
  resolveHeroCropGeometry,
  zoomHeroCrop,
  type HeroCropImageSize,
  type HeroCropProfile,
  type HeroCropWindowGeometry,
} from "@/lib/memorial/hero-crop-geometry";
import { readHeroCollectionCrop, type HeroCropCollection } from "@/lib/memorial/hero";
import { AutosaveIndicator } from "./AutosaveIndicator";
import { BuilderScreen } from "./BuilderScreen";
import { PendingActionLabel } from "./PendingActionLabel";
import { PrimaryButton } from "./PrimaryButton";
import { ArrivingImage } from "@/components/feedback/ArrivingImage";
import { LocalBlobImage } from "./LocalBlobImage";
import screenStyles from "./BuilderScreen.module.css";
import { MoveIcon } from "./MoveIcon";
import styles from "./HeroCropStep.module.css";

interface HeroCropStepCommonProps {
  language: Language;
  /** The memorial's current draft content — PAGE A/PAGE B/PAGE C are
   * already guaranteed done by the time this renders (see
   * lib/builder/guided-flow/hero-step.ts's `needsPageD` and
   * app/builder/[memorialId]/page.tsx). */
  content: MemorialContent;
  /**
   * 13-L2 — the collections this family may choose, in the offer's order
   * (`usableSkinsForOffer`, decided on the server). With both Intemporel
   * and Épure the screen shows the double crop (two cards on Desktop, two
   * successive framings below); otherwise the single Intemporel tool. Absent: the
   * single tool.
   */
  collections?: readonly HeroCropCollection[];
}

export interface AuthenticatedHeroCropStepProps extends HeroCropStepCommonProps {
  mode?: "authenticated";
  /** The Hero's current photo, already resolved server-side — the exact
   * `Media` this screen re-verifies against at Continue time (mission
   * brief section 16), plus a short-lived signed URL to actually display
   * it (never persisted — Mission 030's private-read mechanism, mission
   * brief section 12). */
  photo: { media: Media; readUrl: string };
  /** A bound Server Action — same seam every Guided Flow screen uses. */
  persist: DraftSaveTransport;
}

interface LocalHeroCropStepProps extends HeroCropStepCommonProps {
  mode: "local";
  localMedia: LocalHeroCropPort & { progress?: number };
}

export type HeroCropStepProps = AuthenticatedHeroCropStepProps | LocalHeroCropStepProps;

type CropAutosaveValue =
  | { kind: "authenticated"; content: MemorialContent }
  | { kind: "local"; crop: HeroCrop; cropsBySkin?: HeroCropsBySkin };

/** 13-L2 — each collection's automatic prepositioning (dossier 13-L2 § 3.6):
 * Intemporel centred, Épure the top of the photo kept. */
export const DEFAULT_CROP: Readonly<Record<HeroCropCollection, HeroCrop>> = {
  intemporel: NEUTRAL_HERO_CROP,
  epure: EPURE_DEFAULT_HERO_CROP,
};

/**
 * 13-L2 — the profile each tool offers: Intemporel 4:5 down to 0,85 (the
 * Intemporel Hero draws the Polaroid's bottom margin of an under-filled
 * crop), Épure 941:1040 down to 0,86.
 */
const TOOL_PROFILES: Readonly<Record<HeroCropCollection, HeroCropProfile>> = HERO_CROP_PROFILES;

const SINGLE_COLLECTION: readonly CollectionId[] = [DEFAULT_COLLECTION];

const FAMILY_LABEL_KEY = {
  intemporel: "hero.collectionIntemporel",
  epure: "hero.collectionEpure",
} as const satisfies Record<HeroCropCollection, TranslationKey>;

/** One directional nudge, as a percent of the crop window's own
 * width/height — deliberately small enough for fine control, large
 * enough to be useful from a single press (mission brief section 23:
 * an accessible, keyboard/pointer-independent path to move the focal
 * point). */
const PAN_STEP_PERCENT = 6;

/** Both framings side by side: HeroCropStep.module.css's own breakpoint. */
const SIDE_BY_SIDE = "(min-width: 60rem)";

function subscribeSideBySide(onChange: () => void) {
  const query = window.matchMedia?.(SIDE_BY_SIDE);
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

function useSideBySide(): boolean {
  return useSyncExternalStore(
    subscribeSideBySide,
    () => window.matchMedia?.(SIDE_BY_SIDE).matches ?? false,
    () => false,
  );
}

const UNRESOLVED_IMAGE_SIZE: HeroCropImageSize = { naturalWidth: 0, naturalHeight: 0 };

/**
 * Mission 034 — PAGE D: T07, the Hero photo's crop. A neutral 4:5
 * window (mission brief sections 2-3) the family can move and zoom, but
 * NOT rotate, filter, or have auto-cropped for them (sections 19-20).
 * Structure per the mission brief section 21: a title, a short subtitle
 * ("Ajustez votre photo"), the crop window itself, move + zoom controls,
 * "Réinitialiser", "Changer la photo" and Continue. Never the Hero
 * itself (section 4) — no name, no dates, no shortPhrase, no papier/
 * Polaroid/botanicals/seal, no Light/Dark. T08 stays the first real
 * reveal.
 *
 * ## The geometry is never re-derived here
 *
 * Every pixel of placement math (the "cover" fit, the pan/zoom clamp
 * that guarantees no gap on any photo shape) lives in
 * lib/memorial/hero-crop-geometry.ts — the one shared source of truth
 * this screen and a future T08 renderer both read (mission brief
 * section 18). This component only wires user gestures (pointer drag,
 * the zoom slider, the four directional buttons) into that module's
 * pure `panHeroCrop`/`zoomHeroCrop`, and renders `resolveHeroCropGeometry`'s
 * own output as plain CSS percentages.
 *
 * ## State (mission brief sections 8, 13, 14)
 *
 * The working crop is never a second, parallel piece of state — it is
 * read straight off `content` every render (`hero.photo.crop`,
 * defaulting to `NEUTRAL_HERO_CROP` only for DISPLAY while it is still
 * `null`). Every drag/zoom/nudge/reset calls `writeHeroCrop` and updates
 * `content`, which `useAutosave` then debounces to `persist` — exactly
 * like every other Guided Flow field. That autosaved crop is NOT, by
 * itself, T07 complete: only `commitPageD` at an actual Continue click
 * writes T07's own `StepRecord`. If the family never touched anything
 * and clicks Continue straight away, the submit handler explicitly
 * writes `NEUTRAL_HERO_CROP` first — the neutral framing becomes the
 * family's real, recorded decision, never silently assumed.
 *
 * ## Durability (Mission 034 QG micro-audit)
 *
 * T07's `StepRecord` must never become durable before the crop it
 * corresponds to is itself durably persisted. A React state update
 * followed by a debounced autosave is NOT that guarantee on its own: a
 * drag/zoom edit right before clicking Continue leaves a pending (or
 * already in-flight) autosave of the OLDER, crop-only content that a
 * whole-content, last-write-wins draft save could otherwise apply AFTER
 * this screen's own commit, silently reverting T07. `handleSubmit` (and
 * `handleChangePhoto`, which has the identical exposure for T06) both
 * call `flush()` — `useAutosave`'s own drain-to-quiescence primitive
 * (see lib/builder/autosave-controller.ts's `flush` docstring for the
 * full mechanism) — BEFORE their own explicit `persist(...)` call, and
 * only after disabling every control that could arm a new one in the
 * meantime. If that drain itself fails, the explicit write is never
 * attempted either: a human error is shown and the family stays on this
 * exact screen, never advanced toward T08 on unconfirmed content. The
 * neutral-crop path needs no separate ordering at all — when nothing was
 * ever autosaved, the neutral crop and T07's completion are written
 * together in ONE atomic call, which is strictly stronger than two
 * sequential writes: there is no instant where either could be durable
 * without the other.
 *
 * ## Image dimensions (mission brief section 17)
 *
 * `Media.width`/`Media.height` are never populated by Mission 030 (see
 * types/media.ts) — the real dimensions are read directly off the
 * decoded `<img>` itself (`naturalWidth`/`naturalHeight`, on `onLoad`).
 * Until that fires, geometry renders against a defensive square
 * fallback (`hero-crop-geometry.ts`'s own documented behaviour) rather
 * than crashing or waiting.
 *
 * ## Accessibility (mission brief section 23)
 *
 * Dragging is one path, never the only one: the zoom slider is a real
 * `<input type="range">` (native keyboard support — arrows, Home/End),
 * and four labelled, focusable directional buttons nudge the focal
 * point without ever touching the pointer. `.cropWindow`'s own
 * `touch-action: none` (see its module CSS) only affects gestures
 * starting inside that one box — the page's own scroll is never
 * blocked anywhere else.
 */
export function HeroCropStep(props: HeroCropStepProps) {
  const { language, content: initialContent } = props;
  const localMedia = props.mode === "local" ? props.localMedia : null;
  const collections = props.collections?.length ? props.collections : SINGLE_COLLECTION;
  // One tool per artistic family (two at most), never one per collection.
  const families = [...new Set(collections.map((id) => COLLECTIONS[id].family))];
  const isDouble = families.length > 1;
  const framesEpure = collections.some((id) => COLLECTIONS[id].family === "epure");
  const saveDraft = useRevisionedDraftPersist(props.mode === "local" ? undefined : props.persist);
  const revisionCoordinator = useDraftRevisionCoordinator();
  const stepDone = useStepDone();
  const openStep = useStepDetour();
  const headingId = useId();
  // UX-C — below the Desktop breakpoint, the two framings follow each other;
  // « Continuer » records them only after the last one.
  const sideBySide = useSideBySide();
  const [framing, setFraming] = useState(0);
  const framingHeading = useRef<HTMLHeadingElement | null>(null);
  const framingMoved = useRef(false);
  useEffect(() => {
    if (!framingMoved.current) return;
    framingMoved.current = false;
    framingHeading.current?.focus({ preventScroll: true });
    framingHeading.current?.scrollIntoView?.({ block: "start" });
  }, [framing]);

  const [content, setContent] = useState(initialContent);
  const [localCrop, setLocalCrop] = useState<HeroCrop | null>(() => localMedia?.photo.crop ?? null);
  const [localEpureCrop, setLocalEpureCrop] = useState<HeroCrop | null>(() => localMedia?.photo.cropsBySkin?.epure ?? null);
  const [imageSize, setImageSize] = useState<HeroCropImageSize>(() => localMedia === null
    ? UNRESOLVED_IMAGE_SIZE
    : { naturalWidth: localMedia.photo.width, naturalHeight: localMedia.photo.height });
  const [submitError, setSubmitError] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isReturning, setIsReturning] = useState(false);

  const autosaveValue = useMemo<CropAutosaveValue>(() => {
    if (localMedia === null) return { kind: "authenticated", content };
    // The single tool never sends an Épure crop: the stored one is kept.
    if (!framesEpure || localEpureCrop === null) return { kind: "local", crop: localCrop ?? NEUTRAL_HERO_CROP };
    return { kind: "local", crop: localCrop ?? NEUTRAL_HERO_CROP, cropsBySkin: { epure: localEpureCrop } };
  }, [content, framesEpure, localCrop, localEpureCrop, localMedia]);
  const persistCropValue = useCallback(async (value: CropAutosaveValue) => {
    if (value.kind === "authenticated") return saveDraft!(value.content);
    if (revisionCoordinator === null || localMedia === null) throw new Error("Local crop persistence is unavailable.");
    return revisionCoordinator.commit(content, (expectedRevision) => value.cropsBySkin === undefined
      ? localMedia.saveCrop(value.crop, expectedRevision)
      : localMedia.saveCrop(value.crop, expectedRevision, value.cropsBySkin));
  }, [content, localMedia, revisionCoordinator, saveDraft]);
  const { flush, state: autosaveState, retry: retryAutosave } = useAutosave({
    content: autosaveValue,
    persist: persistCropValue,
  });

  const read = readHeroForEditing(content);
  const controlsDisabled = isSubmitting || isReturning;

  function applyCrop(collection: HeroCropCollection, nextCrop: HeroCrop) {
    if (localMedia !== null) {
      if (collection === "intemporel") setLocalCrop(nextCrop);
      else setLocalEpureCrop(nextCrop);
      return;
    }
    const written = writeHeroCollectionCrop(content, collection, nextCrop);
    if (written.ok) setContent(written.content);
  }

  function handleImageLoad(event: React.SyntheticEvent<HTMLImageElement>) {
    const img = event.currentTarget;
    setImageSize({ naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight });
  }

  async function handleChangePhoto() {
    if (controlsDisabled) return;

    let reopenedContent: MemorialContent | null = null;
    if (localMedia === null) {
      const reopened = reopenPageC(content);
      if (!reopened.ok) {
        setSubmitError(true);
        return;
      }
      reopenedContent = reopened.content;
    }

    // Disabled FIRST — before flush() ever awaits anything — so no new
    // drag/zoom/nudge can arm a further debounce while this drains (see
    // this component's own docstring, "Durability", and
    // autosave-controller.ts's `flush` docstring for the full
    // invariant this closes: a stale, still-pending/in-flight autosave
    // of an EARLIER content snapshot must never be able to land AFTER
    // this write and silently resurrect T06 as completed for the photo
    // the family is about to replace).
    setSubmitError(false);
    setIsReturning(true);
    try {
      await flush();
    } catch {
      setSubmitError(true);
      setIsReturning(false);
      return;
    }

    // UX-A — the photo stays the validated one until another replaces it.
    const detour = await openStep("photo");
    if (detour === "opened") return;
    if (detour === "failed") {
      setSubmitError(true);
      setIsReturning(false);
      return;
    }

    try {
      if (localMedia === null) {
        await saveDraft!(reopenedContent!);
      } else {
        if (revisionCoordinator === null) throw new Error("Local crop persistence is unavailable.");
        await revisionCoordinator.commit(content, localMedia.reopenPhoto);
      }
    } catch {
      setSubmitError(true);
      setIsReturning(false);
      return;
    }

    stepDone();
  }

  function showFraming(index: number) {
    framingMoved.current = true;
    setFraming(index);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isDouble && !sideBySide && framing < families.length - 1) {
      showFraming(framing + 1);
      return;
    }

    if (localMedia !== null) {
      const cropToCommit = localCrop ?? NEUTRAL_HERO_CROP;
      // 13-L2 — the double crop records both framings at Continue, Épure's
      // prepositioning included when it was never touched.
      const cropsBySkin = framesEpure ? { epure: localEpureCrop ?? EPURE_DEFAULT_HERO_CROP } : undefined;
      setSubmitError(false);
      setIsSubmitting(true);
      try {
        if (localCrop !== null || localEpureCrop !== null) await flush();
        if (revisionCoordinator === null) throw new Error("Local crop persistence is unavailable.");
        await revisionCoordinator.commit(content, (expectedRevision) => cropsBySkin === undefined
          ? localMedia.completeCrop(cropToCommit, expectedRevision)
          : localMedia.completeCrop(cropToCommit, expectedRevision, cropsBySkin));
      } catch {
        setSubmitError(true);
        setIsSubmitting(false);
        return;
      }
      stepDone();
      return;
    }

    let toCommit = content;
    // Mission brief section 8 — a framing the family accepted without ever
    // touching it becomes the explicit, recorded crop right now, never
    // silently assumed. 13-L2: the same for Épure in the double crop.
    // The historical crop is always recorded: T07 is not complete without it.
    for (const collection of framesEpure ? (["intemporel", "epure"] as const) : (["intemporel"] as const)) {
      if (read.status !== "ready" || read.hero.photo === null || readHeroCollectionCrop(read.hero, collection) !== null) continue;
      const written = writeHeroCollectionCrop(toCommit, collection, DEFAULT_CROP[collection]);
      if (!written.ok) {
        setSubmitError(true);
        return;
      }
      toCommit = written.content;
    }

    // Disabled FIRST — before flush() ever awaits anything — so nothing
    // else can arm a NEW debounce in the window below (same reasoning as
    // handleChangePhoto above).
    setSubmitError(false);
    setIsSubmitting(true);

    // ## Durability invariant (Mission 034 QG micro-audit)
    //
    // T07's `StepRecord` must never become durable before the crop it
    // corresponds to is itself durably persisted — a whole-content,
    // last-write-wins draft save has no version guard of its own, so a
    // STALE autosave (still pending, or already mid-flight, from a drag
    // or zoom that just happened) landing AFTER this commit would
    // silently revert it. `flush()` drains the autosave controller to
    // durable quiescence FIRST — cancelling any pending debounce timer
    // and awaiting whatever save is already in flight — so by the time
    // `commitPageD`'s own write goes out below, the controller is idle
    // and nothing stale is left that could ever land after it. If that
    // drain itself fails, T07 must never be considered completed either:
    // fail the same way persist's own failure already does (an error
    // notice, isSubmitting cleared, the family stays on this exact
    // screen — never advanced toward T08 on unconfirmed data).
    try {
      await flush();
    } catch {
      setSubmitError(true);
      setIsSubmitting(false);
      return;
    }

    const committed = commitPageD(toCommit, props.mode === "local" ? null : props.photo.media);
    if (!committed.ok) {
      setSubmitError(true);
      setIsSubmitting(false);
      return;
    }

    try {
      await saveDraft!(committed.content);
    } catch {
      setSubmitError(true);
      setIsSubmitting(false);
      return;
    }

    stepDone();
  }

  if (read.status !== "ready" || (localMedia === null && read.hero.photo === null)) {
    return (
      <BuilderScreen progress={0}>
        <p role="alert" className={styles.error}>
          {translate(language, "hero.dataUnavailable")}
        </p>
      </BuilderScreen>
    );
  }

  const cropFor = (collection: HeroCropCollection): HeroCrop => {
    const stored = localMedia === null
      ? readHeroCollectionCrop(read.hero, collection)
      : collection === "intemporel" ? localCrop : localEpureCrop;
    return stored ?? DEFAULT_CROP[collection];
  };
  // UX-A — a local host knows its own photo, which `content` does not hold.
  const localProgress = props.mode === "local" ? props.localMedia.progress : undefined;
  const progress = localProgress ?? heroStepProgress(content, read.hero);
  const renderImage = (geometry: HeroCropWindowGeometry, eager: boolean) => {
    const style = {
      left: `${geometry.leftPercent}%`,
      top: `${geometry.topPercent}%`,
      width: `${geometry.widthPercent}%`,
      height: `${geometry.heightPercent}%`,
    };
    const onLoad = eager ? handleImageLoad : undefined;
    return props.mode === "local" ? (
      <LocalBlobImage
        blob={props.localMedia.photo.blob}
        alt={translate(language, "hero.photoAlt")}
        className={styles.image}
        draggable={false}
        onLoad={onLoad}
        style={style}
      />
    ) : (
      // A signed URL, never a static asset next/image can optimize, and never persisted.
      <ArrivingImage
        src={props.photo.readUrl}
        alt={translate(language, "hero.photoAlt")}
        className={styles.image}
        draggable={false}
        onLoad={onLoad}
        style={style}
      />
    );
  };
  const tool = (collection: HeroCropCollection) => (
    <HeroCropTool
      language={language}
      collection={collection}
      crop={cropFor(collection)}
      imageSize={imageSize}
      disabled={controlsDisabled}
      renderImage={(geometry) => renderImage(geometry, collection === families[0])}
      onChange={(next) => applyCrop(collection, next)}
      onReset={() => applyCrop(collection, DEFAULT_CROP[collection])}
      double={isDouble}
    />
  );

  return (
    <BuilderScreen
      progress={progress}
      wide={isDouble}
      status={<AutosaveIndicator language={language} state={autosaveState} onRetry={retryAutosave} />}
    >
      <div className={styles.copy}>
        <h1 className={styles.title}>{translate(language, "hero.cropTitle")}</h1>
        <p className={styles.subtitle}>
          {translate(language, isDouble ? "hero.cropDoubleSubtitle" : "hero.cropSubtitle")}
        </p>
      </div>

      <form className={styles.form} onSubmit={handleSubmit}>
        {isDouble ? (
          <>
            {/* Phones and tablets: one framing after the other. Desktop: both
                side by side (HeroCropStep.module.css). */}
            <div className={styles.tools}>
              {families.map((collection, index) => (
                <section
                  key={collection}
                  aria-labelledby={`${headingId}-${collection}`}
                  data-framing={collection}
                  data-active={framing === index}
                  className={styles.card}
                >
                  <h2
                    id={`${headingId}-${collection}`}
                    ref={framing === index ? framingHeading : undefined}
                    tabIndex={-1}
                    className={styles.cardTitle}
                  >
                    <span className={styles.counter}>
                      {translateWith(language, "hero.cropCounter", {
                        step: String(index + 1),
                        total: String(families.length),
                      })}
                    </span>{" "}
                    {translate(language, FAMILY_LABEL_KEY[collection])}
                  </h2>
                  {tool(collection)}
                </section>
              ))}
            </div>
          </>
        ) : (
          tool(families[0])
        )}

        <div className={styles.secondaryActions}>
          {isDouble && !sideBySide && framing > 0 && (
            <button
              type="button"
              className={styles.secondaryLink}
              disabled={controlsDisabled}
              onClick={() => showFraming(framing - 1)}
            >
              {translate(language, "hero.cropBackToFirst")}
            </button>
          )}
          <button
            type="button"
            className={styles.secondaryLink}
            disabled={controlsDisabled}
            aria-busy={isReturning || undefined}
            onClick={() => void handleChangePhoto()}
          >
            <PendingActionLabel
              pending={isReturning}
              pendingLabel={translate(language, "common.pleaseWait")}
            >
              {translate(language, "hero.cropChangePhoto")}
            </PendingActionLabel>
          </button>
        </div>

        <div className={screenStyles.ctaWrap}>
          <PrimaryButton
            type="submit"
            disabled={controlsDisabled}
            pending={isSubmitting}
            pendingLabel={translate(language, "autosave.saving")}
          >
            {translate(language, "common.continue")}
          </PrimaryButton>
        </div>

        {submitError && (
          <p role="alert" className={styles.error}>
            {translate(language, "errors.generic")}
          </p>
        )}
      </form>
    </BuilderScreen>
  );
}

/** One directional nudge per press, in percent of the window. */
interface HeroCropToolProps {
  language: Language;
  collection: HeroCropCollection;
  crop: HeroCrop;
  imageSize: HeroCropImageSize;
  disabled: boolean;
  double: boolean;
  renderImage(geometry: HeroCropWindowGeometry): ReactNode;
  onChange(crop: HeroCrop): void;
  onReset(): void;
}

/**
 * 13-L2 — one crop tool: the collection's window (Intemporel 4:5, Épure
 * 941:1040), drag, the four nudges, the zoom slider down to the
 * collection's floor, and "Réinitialiser" back to its prepositioning. The
 * photo alone — never the Hero (dossier 13-L2: no Hero preview while
 * cropping). Below the cover zoom, Épure's free bottom edge fades out as it
 * will on the Hero; Intemporel's leaves the card's own surface.
 */
export function HeroCropTool({ language, collection, crop, imageSize, disabled, double, renderImage, onChange, onReset }: HeroCropToolProps) {
  const profile = TOOL_PROFILES[collection];
  const windowRef = useRef<HTMLDivElement | null>(null);
  const dragState = useRef<{ pointerId: number; lastX: number; lastY: number } | null>(null);
  const geometry = resolveHeroCropGeometry(imageSize, crop, profile);
  const underfilled = isHeroCropUnderfilled(geometry);

  function pan(deltaXPercent: number, deltaYPercent: number) {
    onChange(panHeroCrop(imageSize, crop, deltaXPercent, deltaYPercent, profile));
  }

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (disabled) return;
    // Optional call: not every test/older environment implements Pointer
    // Capture — the drag still works without it, just without the
    // "keep tracking even if the pointer leaves the box" guarantee.
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragState.current = { pointerId: event.pointerId, lastX: event.clientX, lastY: event.clientY };
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragState.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const rect = windowRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;

    const deltaXPercent = ((event.clientX - drag.lastX) / rect.width) * 100;
    const deltaYPercent = ((event.clientY - drag.lastY) / rect.height) * 100;
    dragState.current = { pointerId: drag.pointerId, lastX: event.clientX, lastY: event.clientY };
    pan(deltaXPercent, deltaYPercent);
  }

  function endDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (dragState.current?.pointerId === event.pointerId) dragState.current = null;
  }

  const groupLabel = double
    ? `${translate(language, "hero.cropTitle")} — ${translate(language, FAMILY_LABEL_KEY[collection])}`
    : translate(language, "hero.cropTitle");

  return (
    <div className={styles.tool}>
      <div
        ref={windowRef}
        className={`${styles.cropWindow} ${collection === "epure" ? styles.cropWindowEpure : ""}`}
        data-collection={collection}
        data-underfilled={underfilled || undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div
          className={styles.imageLayer}
          // Épure: the photo's free bottom edge fades into the paper, only
          // when under-filled (same rule as the Hero Épure renderer).
          style={collection === "epure" && underfilled ? {
            WebkitMaskImage: `linear-gradient(to bottom, #000 ${geometry.heightPercent * 0.82}%, transparent ${geometry.heightPercent}%)`,
            maskImage: `linear-gradient(to bottom, #000 ${geometry.heightPercent * 0.82}%, transparent ${geometry.heightPercent}%)`,
          } : undefined}
        >
          {renderImage(geometry)}
        </div>
        {collection === "epure" && double && (
          // E2H: Desktop shows the top of Épure's window; this strip appears
          // on phones only. Shown in the Desktop tool only (validation § 3).
          <p
            className={styles.phoneOnlyBand}
            style={{ height: `${(1 - HERO_EPURE_DESKTOP_VISIBLE_SHARE) * 100}%` }}
          >
            {translate(language, "hero.cropPhoneOnly")}
          </p>
        )}
      </div>

      <div className={styles.moveControls} role="group" aria-label={groupLabel}>
        <button
          type="button"
          className={styles.moveButton}
          disabled={disabled}
          aria-label={translate(language, "hero.cropMoveLeft")}
          onClick={() => pan(-PAN_STEP_PERCENT, 0)}
        >
          <MoveIcon direction="left" />
        </button>
        <button
          type="button"
          className={styles.moveButton}
          disabled={disabled}
          aria-label={translate(language, "hero.cropMoveUp")}
          onClick={() => pan(0, -PAN_STEP_PERCENT)}
        >
          <MoveIcon direction="up" />
        </button>
        <button
          type="button"
          className={styles.moveButton}
          disabled={disabled}
          aria-label={translate(language, "hero.cropMoveDown")}
          onClick={() => pan(0, PAN_STEP_PERCENT)}
        >
          <MoveIcon direction="down" />
        </button>
        <button
          type="button"
          className={styles.moveButton}
          disabled={disabled}
          aria-label={translate(language, "hero.cropMoveRight")}
          onClick={() => pan(PAN_STEP_PERCENT, 0)}
        >
          <MoveIcon direction="right" />
        </button>
      </div>

      <label className={styles.zoomControl}>
        <span className={styles.zoomLabel}>{translate(language, "hero.cropZoomLabel")}</span>
        <input
          type="range"
          className={styles.zoomInput}
          min={minHeroCropZoom(imageSize, profile)}
          max={HERO_CROP_MAX_ZOOM}
          step={0.01}
          value={clampHeroCropZoom(crop.zoom, profile, imageSize)}
          disabled={disabled}
          aria-label={translate(language, "hero.cropZoomLabel")}
          onChange={(event) => onChange(zoomHeroCrop(imageSize, crop, Number(event.target.value), profile))}
        />
      </label>

      <button type="button" className={styles.secondaryLink} disabled={disabled} onClick={onReset}>
        {translate(language, "hero.cropReset")}
      </button>
    </div>
  );
}
