"use client";

import { useCallback, useContext, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { artisticIdentity, artisticIdentityOf, type ArtisticIdentity, type UniverseId } from "@/config/artistic-catalogue";
import type { Language } from "@/config/languages";
import { isDraftRevisionConflict, useDraftRevisionCoordinator } from "@/lib/builder/draft-revision";
import { PreviewFlushRegistryContext } from "@/lib/builder/preview-flush-registry";
import { PreviewOverlayContext } from "@/lib/builder/preview-overlay";
import { translate } from "@/lib/i18n/translate";
import { availableUniverses } from "@/lib/memorial/artistic-choices";
import {
  resolveArtisticConfirmation,
  startArtisticTrial,
  tryArtisticAmbiance,
  tryArtisticIdentity,
  type ArtisticStoredValues,
  type ArtisticTrial,
} from "@/lib/memorial/artistic-trial";
import type { ArtisticConfirmRequest, HeroCrops } from "@/lib/memorial/artistic-trial-port";
import type { HeroCrop } from "@/types/hero";
import { useJourney } from "../journey/journey-context";
import { StyleDialog } from "./StyleDialog";
import { CollectionGallery, UniverseGallery, creationName, universeName } from "./StyleGallery";
import { StyleMenu } from "./StyleMenu";
import { StyleCrop, StyleTrial, type TrialProblem } from "./StyleTrial";
import { StyleStudioContext, type GalleryOpening, type StyleStudioHandle, type StyleStudioPort } from "./style-studio-context";

type View = "menu" | "universes" | "collections" | "trial" | "crop";
type Reading = Awaited<ReturnType<StyleStudioPort["load"]>>;

interface Session {
  /** The way back: the last one is on screen. */
  views: readonly View[];
  universe: UniverseId;
  trial: ArtisticTrial;
  /** The family has chosen something to see: a late reading keeps it. */
  touched: boolean;
  reading: NonNullable<Reading> | null;
  failed: boolean;
  /** Framings adjusted during this trial only. */
  adjusted: Partial<HeroCrops>;
  problem: TrialProblem;
  opening: GalleryOpening | null;
}

/** The screens that frame the photo themselves (T06, T07). */
const PHOTO_SCREENS: readonly string[] = ["photo", "crop"];

class IdentityConflict extends Error {}

const storedKey = (values: ArtisticStoredValues) => `${values.skin}/${values.artisticUniverse ?? ""}/${values.skinVariant}`;

/**
 * UX-H — the one place where a family changes the style of its tribute: the
 * gallery of universes, the personalised trial, its single confirmation and
 * « Mon style ».
 *
 * It wraps the current screen and never unmounts it: while a view is open the
 * screen is only made inert, so its fields, its scroll and what is being typed
 * are found again exactly as they were. A trial is held in memory
 * (13-B's artistic-trial.ts); closing it, by any way, forgets it.
 *
 * Before reading and before writing, what is typed is saved first — the rule
 * of every way out of a Builder screen.
 */
export function StyleStudio({
  language,
  port,
  screenId,
  children,
}: {
  language: Language | null;
  port: StyleStudioPort | null;
  /** Another screen underneath: nothing here concerns it. */
  screenId: string;
  children: ReactNode;
}) {
  const registry = useContext(PreviewFlushRegistryContext);
  const overlay = useContext(PreviewOverlayContext);
  const revision = useDraftRevisionCoordinator();
  const journey = useJourney();
  const [session, setSession] = useState<Session | null>(null);
  const [writing, setWriting] = useState(false);
  const [moving, startMoving] = useTransition();
  const busy = writing || moving;
  const inFlight = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  const held = useRef<Reading>(null);
  const readings = useRef(0);
  /** The revision the last unanswered confirmation was sent with. */
  const sent = useRef<number | null>(null);

  // Just confirmed here: shown as stored until the host has read it again.
  const [confirmed, setConfirmed] = useState<{ over: string; values: Required<ArtisticStoredValues> } | null>(null);
  const stored = port === null ? null : confirmed?.over === storedKey(port.stored) ? confirmed.values : port.stored;

  const identities = useMemo<readonly ArtisticIdentity[]>(() => (port?.offered ?? []).map(artisticIdentity), [port?.offered]);
  const universes = availableUniverses(identities);
  const open = session !== null;

  const release = useCallback(() => {
    readings.current += 1;
    held.current?.release?.();
    held.current = null;
  }, []);

  // Any other screen has just been read: it needs no framing carried over.
  const adoptHeroCrops = revision?.adoptHeroCrops;
  useEffect(() => () => adoptHeroCrops?.(null), [adoptHeroCrops, screenId]);
  const [shownScreen, setShownScreen] = useState(screenId);
  if (shownScreen !== screenId) {
    setShownScreen(screenId);
    setSession(null);
  }
  useEffect(() => release, [release, screenId]);

  const unsure = session?.problem === "unsure";
  const refresh = journey?.refresh;
  const close = useCallback(() => {
    if (inFlight.current) return;
    release();
    setSession(null);
    // What is stored was never known: the screen reads it again.
    if (unsure) refresh?.();
  }, [refresh, release, unsure]);

  const back = useCallback(() => {
    if (inFlight.current) return;
    if (session === null || session.views.length <= 1) return close();
    setSession((current) => current && { ...current, views: current.views.slice(0, -1), problem: null });
  }, [close, session]);

  // The browser's Back goes one view back, and never leaves the screen.
  const backRef = useRef(back);
  useEffect(() => {
    backRef.current = back;
  });
  useEffect(() => (open ? overlay?.opened(() => backRef.current()) : undefined), [open, overlay]);

  // Closed: the keyboard is where it was, when that command still exists.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open && opener.current?.isConnected) opener.current.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);

  /** Reads the tribute as stored now; the trial follows what it says. */
  const read = useCallback(
    async (restart = false) => {
      if (port === null) return;
      release();
      const token = readings.current;
      setSession((current) => current && { ...current, reading: null, failed: false, problem: null });
      let reading: Reading = null;
      try {
        await registry?.flushAll();
        reading = await port.load();
      } catch {
        reading = null;
      }
      if (token !== readings.current) {
        reading?.release?.();
        return;
      }
      const started = reading === null ? null : startArtisticTrial(reading.stored);
      if (reading === null || started === null) {
        reading?.release?.();
        setSession((current) => current && { ...current, failed: true });
        return;
      }
      held.current = reading;
      setSession((current) => {
        if (current === null) return null;
        const keep = !restart && current.touched;
        const trial = keep
          ? tryArtisticAmbiance(tryArtisticIdentity(started, current.trial.shownIdentity), current.trial.wishedVariant)
          : started;
        return {
          ...current,
          reading,
          trial: keep ? { ...trial, wishedVariant: current.trial.wishedVariant } : trial,
          ...(keep ? {} : { touched: false, adjusted: {}, universe: artisticIdentity(trial.shownIdentity).universe }),
        };
      });
    },
    [port, registry, release],
  );

  const start = useCallback(
    (view: View, opening: GalleryOpening | null) => {
      if (stored === null || inFlight.current) return;
      const base = startArtisticTrial(stored);
      if (base === null) return;
      const active = document.activeElement;
      opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
      const trial = opening === null ? base : { ...tryArtisticIdentity(base, opening.shown), wishedVariant: opening.skinVariant };
      setSession({
        views: [view],
        universe: artisticIdentity(trial.shownIdentity).universe,
        trial,
        touched: opening !== null,
        reading: null,
        failed: false,
        adjusted: {},
        problem: null,
        opening,
      });
      void read();
    },
    [read, stored],
  );

  const openView = (view: View, change: Partial<Session> = {}) =>
    setSession((current) => current && { ...current, ...change, problem: null, views: [...current.views, view] });
  const update = (change: (current: Session) => Partial<Session>) =>
    setSession((current) => current && { ...current, ...change(current) });
  const show = (identity: ArtisticIdentity) => (current: Session) => ({
    trial: tryArtisticIdentity(current.trial, identity.id),
    universe: identity.universe,
    touched: true,
  });
  /** One universe: its creations are the gallery. */
  const browse = () => {
    const view = universes.length > 1 ? ("universes" as const) : ("collections" as const);
    setSession((current) => current && { ...current, problem: null, views: current.views[0] === "menu" ? ["menu", view] : [view] });
  };

  async function choose() {
    if (port === null || session === null || session.reading === null || inFlight.current) return;
    const { trial, reading, adjusted, opening } = session;
    const confirmation = resolveArtisticConfirmation(trial);
    if (confirmation.status === "unavailable") return update(() => ({ problem: "save" }));

    // What is confirmed is what is shown: the framing of this creation only.
    const { family } = artisticIdentity(trial.shownIdentity);
    const frame = family === "epure" ? "epure" : "intemporel";
    const crop = adjusted[frame] ?? null;
    const request: ArtisticConfirmRequest = {
      expected: trial.stored,
      choice: confirmation.status === "confirmable"
        ? { skin: confirmation.skin, artisticUniverse: confirmation.artisticUniverse, skinVariant: confirmation.skinVariant }
        : trial.stored,
      crops: crop === null || sameCrop(crop, reading.crops[frame]) ? {} : { [frame]: crop },
      completesReveal: opening !== null,
    };
    // The very same creation, untouched: nothing to write, the path goes on.
    if (confirmation.status === "unchanged" && !request.completesReveal && Object.keys(request.crops).length === 0) return close();

    inFlight.current = true;
    setWriting(true);
    update(() => ({ problem: null }));
    let attempted: number | null = null;
    try {
      await registry?.flushAll();
      const operation = async (expectedRevision: number) => {
        attempted = expectedRevision;
        const result = await port.confirm(request, expectedRevision);
        // The style alone changed elsewhere: what is typed here is not concerned.
        if (result.status === "conflict" && result.on === "identity") throw new IdentityConflict();
        return result;
      };
      if (revision === null) await operation(0);
      else await revision.commit(null, operation);
    } catch (error) {
      const problem: TrialProblem =
        error instanceof IdentityConflict ? "conflict"
        : isDraftRevisionConflict(error) ? "draft"
        // « Not saved » is said only once certain: nothing was sent, or the
        // server refused and nothing is stored. Without an answer, the write
        // may still be on its way: the family checks, a moment later.
        : attempted === null || (wasAnswered(port, error) && (await isUntouched(port, trial.stored, attempted))) ? "save"
        : "unsure";
      sent.current = attempted;
      inFlight.current = false;
      setWriting(false);
      update(() => ({ problem }));
      return;
    }

    if (Object.keys(request.crops).length > 0 && reading.hero.photo !== null) {
      revision?.adoptHeroCrops({ mediaId: reading.hero.photo.mediaId, before: reading.crops, after: { ...reading.crops, ...request.crops } });
    }
    setConfirmed({ over: storedKey(port.stored), values: request.choice });
    inFlight.current = false;
    setWriting(false);
    if (opening === null) {
      close();
      journey?.refresh?.();
      return;
    }
    // From the reveal, the next question arrives together with the closing.
    startMoving(() => {
      opening.onChosen();
      release();
      setSession(null);
    });
  }

  /** An answer that never came: what is stored decides, never a guess. */
  async function verify() {
    if (port === null || session === null || sent.current === null || inFlight.current) return;
    inFlight.current = true;
    setWriting(true);
    const now = await readStored(port);
    inFlight.current = false;
    setWriting(false);
    if (now === null) return;
    if (now.revision === sent.current && storedKey(now.stored) === storedKey(session.trial.stored)) return update(() => ({ problem: "save" }));
    // Written after all, here or elsewhere: the Builder opens again on what is stored.
    window.location.reload();
  }

  /** After a conflict: what is stored now, in place of what was shown. */
  function reload() {
    void read(true);
    journey?.refresh?.();
  }

  const available = language !== null && port !== null && identities.length > 1 && artisticIdentityOf(port.stored.skin, port.stored.artisticUniverse) !== null;
  const tributeKey = port?.tributeKey ?? "";
  const hasMenu = available && port.menu;
  const offersUniverses = available && universes.length > 1;
  const handle = useMemo<StyleStudioHandle | null>(
    () =>
      available
        ? {
            tributeKey,
            offersUniverses,
            openMenu: hasMenu ? () => start("menu", null) : null,
            openGallery: (opening) => start(offersUniverses ? "universes" : "collections", opening),
          }
        : null,
    [available, hasMenu, offersUniverses, start, tributeKey],
  );

  const view = session?.views.at(-1) ?? null;
  return (
    <StyleStudioContext.Provider value={handle}>
      {/* Always this same wrapper: the screen is made inert, never unmounted. */}
      <div inert={open}>{children}</div>
      {session !== null && view !== null && language !== null && (
        <StyleDialog
          key={view}
          language={language}
          title={viewTitle(language, view, session, universes.length > 1)}
          sheet={view === "menu"}
          locked={busy}
          onBack={session.views.length > 1 ? back : undefined}
          onClose={close}
        >
          {view === "menu" && (
            <StyleMenu
              language={language}
              identities={identities}
              trial={session.trial}
              onIdentity={(identity) => update(show(identity))}
              onAmbiance={(variant) => update((current) => ({ trial: tryArtisticAmbiance(current.trial, variant), touched: true }))}
              onSee={() => openView("trial")}
              onBrowse={browse}
              onCancel={close}
            />
          )}
          {view === "universes" && (
            <UniverseGallery language={language} identities={identities} onOpen={(universe) => openView("collections", { universe })} />
          )}
          {view === "collections" && (
            <CollectionGallery
              language={language}
              identities={identities}
              universe={session.universe}
              onTry={(identity) => openView("trial", show(identity)(session))}
            />
          )}
          {view === "trial" && (
            <StyleTrial
              language={language}
              identities={identities}
              trial={session.trial}
              data={session.reading}
              failed={session.failed}
              crops={{ intemporel: null, epure: null, ...session.reading?.crops, ...session.adjusted }}
              busy={busy}
              problem={session.problem}
              onRetryLoad={() => void read()}
              onAmbiance={(variant) => update((current) => ({ trial: tryArtisticAmbiance(current.trial, variant), touched: true, problem: null }))}
              onOther={(identity) => update((current) => ({ ...show(identity)(current), problem: null }))}
              onAdjust={PHOTO_SCREENS.some((id) => screenId.endsWith(id)) ? undefined : () => openView("crop")}
              onBrowse={universes.length > 1 ? browse : undefined}
              onChoose={() => void choose()}
              onReload={reload}
              onVerify={() => void verify()}
            />
          )}
          {view === "crop" && session.reading !== null && (
            <StyleCrop
              language={language}
              identity={artisticIdentity(session.trial.shownIdentity)}
              photoUrl={session.reading.photoUrl}
              initial={cropOf(session)}
              onApply={(crop) => {
                const frame = artisticIdentity(session.trial.shownIdentity).family === "epure" ? "epure" : "intemporel";
                update((current) => ({ adjusted: { ...current.adjusted, [frame]: crop }, views: current.views.slice(0, -1) }));
              }}
              onCancel={back}
            />
          )}
        </StyleDialog>
      )}
    </StyleStudioContext.Provider>
  );
}

async function readStored(port: StyleStudioPort) {
  try {
    const now = await port.load();
    now?.release?.();
    return now;
  } catch {
    return null;
  }
}

/** A Server Action's own failure carries a digest; a lost connection, a
 * gateway that gave up, do not. */
function wasAnswered(port: StyleStudioPort, error: unknown): boolean {
  return port.onDevice === true || (typeof error === "object" && error !== null && "digest" in error);
}

/** Style and draft exactly as before the confirmation was sent. */
async function isUntouched(port: StyleStudioPort, stored: Required<ArtisticStoredValues>, revision: number): Promise<boolean> {
  const now = await readStored(port);
  return now !== null && now.revision === revision && storedKey(now.stored) === storedKey(stored);
}

function sameCrop(a: HeroCrop, b: HeroCrop | null): boolean {
  return b !== null && a.focalX === b.focalX && a.focalY === b.focalY && a.zoom === b.zoom;
}

function cropOf({ trial, reading, adjusted }: Session): HeroCrop | null {
  const frame = artisticIdentity(trial.shownIdentity).family === "epure" ? "epure" : "intemporel";
  return adjusted[frame] ?? reading?.crops[frame] ?? null;
}

function viewTitle(language: Language, view: View, { trial, universe }: Session, namesUniverse: boolean): string {
  switch (view) {
    case "menu":
      return translate(language, "style.menuTitle");
    case "universes":
      return translate(language, "style.universes");
    case "collections":
      return universeName(language, universe);
    case "trial":
      return creationName(language, artisticIdentity(trial.shownIdentity), namesUniverse);
    case "crop":
      return translate(language, "hero.cropTitle");
  }
}
