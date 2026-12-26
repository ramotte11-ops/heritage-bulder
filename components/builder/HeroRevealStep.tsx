"use client";

import { useRef, useState } from "react";
import { useJourney, useStepDetour, useStepDone } from "./journey/journey-context";
import { artisticAmbiance, artisticIdentityOf, heroCompositionOf } from "@/config/artistic-catalogue";
import type { Language } from "@/config/languages";
import {
  COLLECTIONS,
  DEFAULT_COLLECTION,
  effectiveVariant,
  isCollectionId,
  offersAmbianceChoice,
  type CollectionId,
  type SkinVariant,
} from "@/config/skins";
import type { MemorialContent } from "@/types/memorial";
import type { Media } from "@/types/media";
import type { LocalHeroRevealPort } from "@/lib/media/local-photo";
import { translate } from "@/lib/i18n/translate";
import {
  commitPageE,
  heroStepProgress,
  readHeroForEditing,
  reopenPageD,
  writeHeroCollectionCrop,
} from "@/lib/builder/guided-flow/hero-step";
import { readGuidedFlowState } from "@/lib/builder/guided-flow/flow-state";
import { EPURE_DEFAULT_HERO_CROP } from "@/lib/memorial/hero-crop-geometry";
import { readHeroCollectionCrop } from "@/lib/memorial/hero";
import { HeroEpure } from "@/components/memorial/hero/HeroEpure";
import { HeroIntemporel } from "@/components/memorial/hero/HeroIntemporel";
import { resolveSectionRenderer } from "@/config/memorial-section-renderers";
import { COLLECTION_CARDS } from "./collection-cards";
import { BuilderScreen } from "./BuilderScreen";
import { BuilderChrome } from "./BuilderChrome";
import { PrimaryButton } from "./PrimaryButton";
import { HeroEnlarge, HeroGlance } from "./HeroGlance";
import { TributeScope } from "./TributeScope";
import { FloatingInvitation } from "./preview/publication/FloatingInvitation";
import { PaletteIcon } from "./style/StyleEntry";
import { useStyleStudio } from "./style/style-studio-context";
import { useRevealInvitation } from "./style/use-reveal-invitation";
import { ArrivingImage } from "@/components/feedback/ArrivingImage";
import styles from "./HeroRevealStep.module.css";
import {
  useDraftRevisionCoordinator,
  useRevisionedDraftPersist,
  type ConfigurationSaveResponse,
  type DraftSaveTransport,
} from "@/lib/builder/draft-revision";

interface HeroRevealStepCommonProps {
  language: Language;
  /** The memorial's current draft content — PAGE A through PAGE D are
   * already guaranteed done by the time this renders (see
   * lib/builder/guided-flow/hero-step.ts's `needsPageE` and
   * app/builder/[memorialId]/page.tsx). */
  content: MemorialContent;
  initialSkinVariant: SkinVariant;
  /** 13-L2 — the collections the server offers this family
   * (`builderCollectionChoices`). Two collections turn on the artistic
   * selection and the collection controls; absent or one collection keeps
   * the historical single-collection screen exactly as it was. */
  collections?: readonly CollectionId[];
  /** 13-L2 — `memorials.skin` (or the guest draft's `skinId`) as stored:
   * the collection a revision of an already confirmed T08 starts on. A
   * cultural skin, or none, starts on Intemporel (the historical screen). */
  initialSkin?: string;
  /** 13-B.02 — the stored artistic universe. The Hero is drawn with it, never
   * changed here: choosing a universe belongs to the UX-H gallery. */
  initialUniverse?: string | null;
  /** 13-L2-R1 — « Choisir cette collection » from the Preview's comparison:
   * an already confirmed T08 opens directly on this collection. Ignored
   * unless both collections are offered and T08 is confirmed; it writes
   * nothing — the explicit confirmation (or « Annuler ») still decides. */
  initialChoice?: CollectionId;
}

export interface AuthenticatedHeroRevealStepProps extends HeroRevealStepCommonProps {
  mode?: "authenticated";
  /** The Hero's current photo, already resolved server-side — the exact
   * `Media` this screen re-verifies against at Continue time (the same
   * discipline `HeroCropStep`/`commitPageD` already apply), plus a
   * short-lived signed URL to actually display it. */
  photo: { media: Media; readUrl: string };
  /** `memorials.skin_variant` as currently persisted (Mission 029B: set
   * once, unconditionally, at redemption — `"light"` today for every
   * real memorial). This is only ever the STARTING point for the
   * family's local ambiance selector below, never re-read while this
   * screen is mounted. */
  /** A bound Server Action — same seam every Guided Flow screen uses. */
  persist: DraftSaveTransport;
  /** A bound Server Action (app/builder/[memorialId]/hero-reveal-actions.ts)
   * — the ONLY write onto `memorials.skin_variant` this screen ever
   * makes, and only at the Continue click (never on every selector change —
   * see this component's own docstring, "Preview vs. confirmation"). */
  saveSkinVariant: (skinVariant: string) => Promise<ConfigurationSaveResponse | void>;
  /** 13-L2 — a bound `saveSkinAction`: the collection write, made only at
   * the confirmation click, before the ambiance and T08 (see "13-L2"). */
  saveSkin?: (skin: string) => Promise<ConfigurationSaveResponse | void>;
}

interface LocalHeroRevealStepProps extends HeroRevealStepCommonProps {
  mode: "local";
  localMedia: LocalHeroRevealPort;
}

export type HeroRevealStepProps = AuthenticatedHeroRevealStepProps | LocalHeroRevealStepProps;

/**
 * Mission 035 — PAGE E: T08, the Hero's first real reveal.
 *
 * "Ce n'est ni un formulaire, ni une card, ni une miniature. C'est la
 * première récompense émotionnelle du parcours." (mission brief section
 * 15). Everything below the slim Builder bar is the REAL `HeroIntemporel`
 * renderer — the same one a future Live Preview and the published
 * memorial page will use, never a miniature or a mock built specially
 * for this screen (mission brief section 3).
 *
 * ## QG Hero Runtime Fidelity mini-mission — `BuilderScreen` dropped for
 * the real Hero (post-Mission-035 correction)
 *
 * This screen originally wrapped `HeroIntemporel` in `BuilderScreen`,
 * whose own `.frame` caps at 600px desktop / 335px mobile
 * (BuilderScreen.module.css) — the right width for T01-T07's narrow
 * forms, but never meant to also bound the Hero's own immersive
 * composition. A forensic audit (QG, pre-Mission-040) traced the
 * "carte/timbre centrée" effect visible on `/builder/demo` straight to
 * this: `HeroIntemporel` itself carries no `max-width` of its own
 * (HeroIntemporel.module.css) and would gladly render at its master's
 * native size (1536×1024 desktop, 941×1672 mobile) — `.frame` was the
 * only thing shrinking it.
 *
 * `DeathNoticePreviewStep.tsx` (A03) had already hit, and fixed, the
 * exact same defect in Mission 039B — its own docstring documents the
 * PO's "card inside a card" rejection of wrapping `DeathNoticeIntemporel`
 * in `BuilderScreen`. This screen now follows that SAME principle, one
 * level down: a plain `<main>` with its own slim `.builderBar` (progress
 * + title) and `.builderControls` (CTA) — each independently
 * capped at a modest reading width (28rem, A03's own convention for a
 * Builder-only strip) — bracketing the Hero, which sits in `.stage` at
 * its own `max-width: 1536px` (the desktop master's own native width,
 * chosen from the Hero masters themselves per this mini-mission's brief
 * — never A03's 841px/1672px, which belong to a differently-sized
 * Studio pack). Below that cap the Hero renders at a genuinely
 * generous size on both desktop and mobile (no more
 * 335px mobile ceiling); above it, the desktop master is capped at its
 * own native resolution rather than upscaled.
 *
 * `BuilderScreen` is kept for exactly one case below — no real Hero to
 * show at all (`read.status !== "ready"`) — the same "keep the chrome
 * only where there is no real Memorial to render" split A03 already
 * uses for its own corrupted/unavailable states.
 *

 * ## Correction Light / Dark — the choice above the Hero, and the way back
 *
 * Production showed the family could not find the ambiance: a small
 * underlined link UNDER the Hero (itself close to full-viewport, taller
 * than the screen on mobile), and no « Mon parcours » on this screen. The
 * choice is now a labelled two-option selector (« Ambiance de votre
 * hommage » — Claire / Sombre) in the Builder strip ABOVE the Hero, and
 * the strip carries `BuilderChrome` like every other screen: « Mon
 * parcours » and, when T08 is reopened for revision, the way back to
 * where the family stopped. Builder chrome only — the Hero, its Masters
 * and its composition are untouched; the semantics below are unchanged.
 *
 * ## Preview vs. confirmation (mission brief section 16-17)
 *
 * `previewVariant` is local React state ONLY — it starts at
 * `initialSkinVariant` and changing it never calls `saveSkinVariant` or
 * `persist`; it is gone the moment this component unmounts (a refresh,
 * a navigation away). The family can switch between « Claire » and
 * « Sombre » freely, as many times as they like, and the Hero follows at
 * once, with nothing durable happening at all. Only the explicit "Continuer
 * avec cette ambiance" click writes anything.
 *
 * ## The durable ordering (mission brief section 17 — QG-locked)
 *
 * `handleSubmit` performs the three writes in the exact required order,
 * each one gating the next:
 *
 *   1. `saveSkinVariant(previewVariant)` — persists `memorials.skin_variant`.
 *      If this rejects, nothing else runs: T08 stays incomplete, and the
 *      family sees the same generic error every other Guided Flow step
 *      uses on a failed save.
 *   2. `commitPageE(content, photo.media)` — the pure, I/O-free content
 *      write, re-verifying (exactly like `commitPageD`) that the photo
 *      is STILL a real, ready, hero-purpose media before marking T08
 *      completed at all.
 *   3. `persist(committed.content)` — the actual durable write of that
 *      `StepRecord`. If THIS rejects — `skin_variant` already durable,
 *      but T08's own record failed to save — T08 is still incomplete:
 *      the family stays on this exact screen, and clicking Continue
 *      again simply retries step 1 (idempotent: re-writing the same
 *      `skin_variant` is a no-op) and then step 2-3 again — a safe,
 *      idempotent resume with no special-cased recovery path needed.
 *
 * ## 13-L2 — artistic selection, two collections, one confirmation
 *
 * Only when the server offers both collections (`collections`), T08 opens
 * on the selection: « Quelle atmosphère souhaitez-vous donner à son
 * hommage ? », two equal cards (none preselected, no price) and
 * « Découvrir mon hommage ». The reveal then shows the chosen collection's
 * real Hero — `HeroEpure` (Light only, no ambiance control) or
 * `HeroIntemporel` (with « Ambiance de votre hommage »). « Découvrir
 * l'autre collection » switches the preview, « Ajuster la photo » goes back
 * to T07 (both crops kept). Like the ambiance, the previewed collection is
 * local state only: nothing is written before « Continuer avec cette
 * collection ». The confirmation then writes, each step gating the next:
 * the collection (`saveSkin`), the ambiance (Intemporel only — Épure keeps
 * the stored Intemporel ambiance untouched), Épure's prepositioned crop if
 * the family never set one, then T08 (`commitPageE` + `persist`). A
 * revision of an already confirmed T08 opens straight on the reveal of the
 * stored collection.
 *
 * ## UX-H01 — « Un hommage qui lui ressemble »
 *
 * Once the Hero has been contemplated, a floating invitation proposes the
 * gallery of universes — only where several universes are open to this family.
 * It comes by itself once, at the first reveal, never again once closed; a
 * discreet command under the Hero opens it whenever the family wishes.
 * « Continuer mon hommage » only closes it: the screen's own « Continuer »
 * stays the confirmation. A creation chosen in the gallery is confirmed there
 * and completes T08 in the same write (StyleStudio.tsx).
 *
 * ## UX-H — the whole Hero at a glance
 *
 * The reveal opens on one screen: the Hero entire, as large as that screen
 * leaves it (HeroGlance), « Agrandir » and « Continuer » under it. The other
 * commands follow below.
 *
 * Never uses `useAutosave`: unlike PAGE D's crop, there is no
 * continuously-edited field here that needs debouncing — only one
 * discrete, all-or-nothing action.
 */
export function HeroRevealStep(props: HeroRevealStepProps) {
  const { language, content, initialSkinVariant } = props;
  const localMedia = props.mode === "local" ? props.localMedia : null;
  const saveDraft = useRevisionedDraftPersist(props.mode === "local" ? undefined : props.persist);
  const draftRevision = useDraftRevisionCoordinator();
  const stepDone = useStepDone();
  const openStep = useStepDetour();
  const journey = useJourney();

  const collections = props.collections ?? SINGLE_COLLECTION;
  const isDouble = collections.length > 1;
  const storedSkin: CollectionId =
    props.initialSkin !== undefined && isCollectionId(props.initialSkin) ? props.initialSkin : DEFAULT_COLLECTION;
  const startsOnSelection = isDouble && readGuidedFlowState(content).T08?.status !== "completed";

  const [previewVariant, setPreviewVariant] = useState<SkinVariant>(initialSkinVariant);
  const [phase, setPhase] = useState<"selection" | "reveal">(startsOnSelection ? "selection" : "reveal");
  const adopted =
    isDouble && !startsOnSelection && props.initialChoice !== undefined && collections.includes(props.initialChoice)
      ? props.initialChoice
      : null;
  const [choice, setChoice] = useState<CollectionId | null>(startsOnSelection ? null : (adopted ?? storedSkin));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(false);

  // Single collection: the historical screen, whatever is stored.
  const shownSkin: CollectionId = isDouble ? (choice ?? storedSkin) : collections[0] ?? DEFAULT_COLLECTION;
  // 13-B.02 — a stored cultural identity: its composition, its one ambiance.
  const universe = props.initialUniverse ?? null;
  const identity = universe === null ? null : artisticIdentityOf(shownSkin, universe);
  const composition = identity === null ? null : heroCompositionOf(identity);
  const identityAmbiance = identity === null ? null : artisticAmbiance(identity, previewVariant);
  const ambianceChoice = identity === null ? offersAmbianceChoice(shownSkin) : identity.ambiances.length > 1;
  const shownVariant = identityAmbiance ?? previewVariant;
  // Épure's window has a crop of its own, prepositioned when never set.
  const ownFraming = COLLECTIONS[shownSkin].family === "epure";

  const read = readHeroForEditing(content);

  // UX-H01 — the invitation to the universes, where there are any to discover.
  const studio = useStyleStudio();
  const stage = useRef<HTMLDivElement | null>(null);
  const invites = studio !== null && studio.offersUniverses;
  const invitation = useRevealInvitation({
    stage,
    hero: `${phase}/${shownSkin}/${shownVariant}`,
    tributeKey: invites ? studio.tributeKey : null,
    active: phase === "reveal" && !isSubmitting && readGuidedFlowState(content).T08?.status !== "completed",
  });

  // An identity that cannot be drawn is never replaced by another Hero.
  if (read.status !== "ready" || (universe !== null && identityAmbiance === null) || (localMedia === null && read.hero.photo === null)) {
    return (
      <BuilderScreen progress={0}>
        <p role="alert" className={styles.error}>
          {translate(language, "hero.dataUnavailable")}
        </p>
      </BuilderScreen>
    );
  }

  const readyHero = read.hero;
  const progress = localMedia === null ? heroStepProgress(content, read.hero) : localMedia.progress;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(false);
    setIsSubmitting(true);

    if (props.mode === "local") {
      try {
        if (draftRevision === null) throw new Error("Local reveal persistence is unavailable.");
        const localPhoto = props.localMedia.photo;
        await draftRevision.commit(content, (expectedRevision) =>
          isDouble
            ? props.localMedia.completeReveal(
                ambianceChoice ? previewVariant : initialSkinVariant,
                expectedRevision,
                {
                  skinId: shownSkin,
                  ...(ownFraming && localPhoto.cropsBySkin?.epure == null
                    ? { cropsBySkin: { ...localPhoto.cropsBySkin, epure: EPURE_DEFAULT_HERO_CROP } }
                    : {}),
                },
              )
            : props.localMedia.completeReveal(previewVariant, expectedRevision),
        );
      } catch {
        setSubmitError(true);
        setIsSubmitting(false);
        return;
      }
      stepDone();
      return;
    }

    if (isDouble && props.saveSkin !== undefined) {
      try {
        // 13-L2 — the collection, durable before anything else.
        const result = await props.saveSkin(shownSkin);
        if (result?.status === "conflict") {
          draftRevision?.reportConflict(content, { content, skin: shownSkin });
          setSubmitError(true);
          setIsSubmitting(false);
          return;
        }
      } catch {
        setSubmitError(true);
        setIsSubmitting(false);
        return;
      }
    }

    if (ambianceChoice) {
      try {
        // Step 1 — durable FIRST. A rejection here leaves T08 incomplete;
        // nothing below ever runs.
        const result = await props.saveSkinVariant(previewVariant);
        if (result?.status === "conflict") {
          draftRevision?.reportConflict(content, { content, skinVariant: previewVariant });
          setSubmitError(true);
          setIsSubmitting(false);
          return;
        }
      } catch {
        setSubmitError(true);
        setIsSubmitting(false);
        return;
      }
    }

    // 13-L2 — Épure confirmed without a crop of its own (a draft framed
    // before the double crop): its prepositioning becomes the stored crop.
    let revealContent = content;
    if (ownFraming && readHeroCollectionCrop(readyHero, "epure") === null) {
      const preset = writeHeroCollectionCrop(content, "epure", EPURE_DEFAULT_HERO_CROP);
      if (!preset.ok) {
        setSubmitError(true);
        setIsSubmitting(false);
        return;
      }
      revealContent = preset.content;
    }

    // Step 2 — the pure content half, only attempted once step 1 has
    // actually succeeded.
    const committed = commitPageE(revealContent, props.photo.media);
    if (!committed.ok) {
      setSubmitError(true);
      setIsSubmitting(false);
      return;
    }

    try {
      // Step 3 — T08's own StepRecord becomes durable only here.
      await saveDraft!(committed.content);
    } catch {
      setSubmitError(true);
      setIsSubmitting(false);
      return;
    }

    stepDone();
  }

  /** 13-L2 — « Ajuster la photo »: back to T07, both crops kept. */
  async function handleAdjustPhoto() {
    if (isSubmitting) return;
    setSubmitError(false);
    setIsSubmitting(true);
    // UX-A — an ambiance already chosen stays chosen while the photo is adjusted.
    const detour = await openStep("crop");
    if (detour === "opened") return;
    if (detour === "failed") {
      setSubmitError(true);
      setIsSubmitting(false);
      return;
    }
    try {
      if (props.mode === "local") {
        const reopenCrop = props.localMedia.reopenCrop;
        if (draftRevision === null || reopenCrop === undefined) throw new Error("Local crop reopening is unavailable.");
        await draftRevision.commit(content, reopenCrop);
      } else {
        const reopened = reopenPageD(content);
        if (!reopened.ok) throw new Error("Hero crop reopening refused.");
        await saveDraft!(reopened.content);
      }
    } catch {
      setSubmitError(true);
      setIsSubmitting(false);
      return;
    }
    stepDone();
  }

  if (phase === "selection") {
    return (
      <main className={styles.page}>
        <div className={styles.builderBar}>
          <BuilderChrome progress={progress} />
          <div className={styles.column}>
            <h1 id="hero-selection-title" className={styles.title}>
              {translate(language, "hero.selectionTitle")}
            </h1>
          </div>
        </div>
        <form
          className={styles.selection}
          onSubmit={(event) => {
            event.preventDefault();
            if (choice === null) return;
            setPhase("reveal");
            // The Hero is met from its top, wherever the cards were left.
            document.documentElement.scrollTop = 0;
          }}
        >
          <div role="radiogroup" aria-labelledby="hero-selection-title" className={styles.collectionCards}>
            {collections.map((id) => {
              const card = COLLECTION_CARDS[id];
              return (
                <label key={id} className={styles.collectionCard} data-selected={choice === id}>
                  <input
                    type="radio"
                    name="hero-collection"
                    value={id}
                    className={styles.ambianceInput}
                    checked={choice === id}
                    onChange={() => setChoice(id)}
                  />
                  {/* 13-L2-R1 — illustration recadrée dans le décor Studio de la
                      collection (référence artistique validée), décorative. */}
                  <picture className={styles.collectionArt}>
                    <source srcSet={card.art.avif} type="image/avif" />
                    <ArrivingImage src={card.art.fallback} alt="" width={941} height={420} decoding="async" />
                  </picture>
                  <span className={styles.collectionBody}>
                    <span className={styles.collectionName}>{translate(language, card.name)}</span>
                    <span className={styles.collectionText}>{translate(language, card.text)}</span>
                    <span className={styles.collectionLooks}>
                      <span className={styles.swatches} aria-hidden="true">
                        {COLLECTIONS[id].variants.map((swatch) => (
                          <span key={swatch} className={styles.swatch} data-swatch={swatch} />
                        ))}
                      </span>
                      {translate(language, card.looks)}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
          <div className={styles.ctaWrap}>
            <PrimaryButton type="submit" disabled={choice === null}>
              {translate(language, "hero.selectionDiscover")}
            </PrimaryButton>
          </div>
        </form>
      </main>
    );
  }

  const otherSkins = collections.filter((id) => id !== shownSkin);
  // 13-L2-D — « Changer de style »: T08 reopened for revision. « Annuler »
  // leaves without writing anything (the trial was local state only).
  const styleRevision = isDouble && journey !== null && journey.snapshot.revising === "reveal";
  const confirmKey = styleRevision ? "hero.changeStyleConfirm" : "common.continue";

  const hero = (
    <TributeScope>
      {resolveSectionRenderer("hero", shownSkin) === "HeroEpure" ? (
        <HeroEpure
          hero={read.hero}
          photo={
            props.mode === "local"
              ? { readUrl: props.localMedia.photo.readUrl, crop: props.localMedia.photo.cropsBySkin?.epure ?? null }
              : { readUrl: props.photo.readUrl }
          }
          language={language}
          composition={composition?.collection === "epure" ? composition : null}
        />
      ) : (
        <HeroIntemporel
          hero={read.hero}
          photo={props.mode === "local" ? props.localMedia.photo : props.photo}
          skinVariant={shownVariant}
          language={language}
          composition={composition?.collection === "intemporel" ? composition : null}
        />
      )}
    </TributeScope>
  );

  return (
    <main className={styles.page}>
      {/* One screen: the whole Hero, and what goes on from it. */}
      <div className={styles.opening}>
        <div className={styles.builderBar}>
          <BuilderChrome progress={progress} />
          <div className={styles.head}>
            <h1 className={styles.title}>{translate(language, "hero.revealTitle")}</h1>
            {ambianceChoice && (
            <fieldset className={styles.ambiance} disabled={isSubmitting}>
              <legend className={styles.ambianceLegend}>{translate(language, "hero.ambianceLabel")}</legend>
              <div className={styles.ambianceOptions}>
                {COLLECTIONS[shownSkin].variants.map((variant) => (
                  <label key={variant} className={styles.ambianceOption}>
                    <input
                      type="radio"
                      name="hero-ambiance"
                      value={variant}
                      className={styles.ambianceInput}
                      checked={previewVariant === variant}
                      onChange={() => setPreviewVariant(variant)}
                    />
                    <span className={styles.ambianceText}>
                      {translate(language, variant === "light" ? "hero.ambianceLight" : "hero.ambianceDark")}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            )}
          </div>
        </div>

        <div
          ref={stage}
          className={styles.stage}
          data-hero-skin-variant={effectiveVariant(shownSkin, shownVariant)}
          data-hero-collection={shownSkin}
        >
          <HeroGlance>{hero}</HeroGlance>
        </div>

        {invites && (
          <FloatingInvitation
            language={language}
            ambiance="dark"
            state="universes"
            title={translate(language, "style.inviteTitle")}
            lede={translate(language, "style.inviteText")}
            end={invitation.end}
            arrival={isSubmitting ? null : invitation.arrival}
            pill={false}
            flat
            proposes={false}
            review
            reviewLabel={translate(language, "style.inviteContinue")}
            onOpen={invitation.show}
            onClose={invitation.dismiss}
          >
            <form
              onSubmit={(event) => {
                event.preventDefault();
                invitation.dismiss();
                studio.openGallery({
                  shown: `${shownSkin}-${identity?.universe ?? "universel"}`,
                  skinVariant: previewVariant,
                  onChosen: stepDone,
                });
              }}
            >
              <PrimaryButton type="submit">{translate(language, "style.inviteDiscover")}</PrimaryButton>
            </form>
          </FloatingInvitation>
        )}

        <div className={styles.next}>
          {submitError && (
            <p role="alert" className={styles.error}>
              {translate(language, "errors.generic")}
            </p>
          )}
          <HeroEnlarge language={language} disabled={isSubmitting} className={styles.collectionAction}>
            {hero}
          </HeroEnlarge>
          <form className={styles.confirm} onSubmit={handleSubmit}>
            <PrimaryButton
              type="submit"
              disabled={isSubmitting}
              pending={isSubmitting}
              pendingLabel={translate(language, "autosave.saving")}
            >
              {translate(language, confirmKey)}
            </PrimaryButton>
          </form>
        </div>
      </div>

      {isDouble && (
        <div className={styles.builderControls}>
          <div className={styles.collectionActions}>
            {otherSkins.map((id) => (
              <button
                key={id}
                type="button"
                className={styles.collectionAction}
                disabled={isSubmitting}
                onClick={() => setChoice(id)}
              >
                {otherSkins.length === 1
                  ? translate(language, "hero.revealOtherCollection")
                  : translate(language, "hero.revealNamedCollection").replace("{name}", translate(language, COLLECTION_CARDS[id].name))}
              </button>
            ))}
            <button
              type="button"
              className={styles.collectionAction}
              disabled={isSubmitting}
              onClick={handleAdjustPhoto}
            >
              {translate(language, "hero.revealAdjustPhoto")}
            </button>
            {invites && (
              <button
                type="button"
                className={styles.collectionAction}
                aria-haspopup="dialog"
                disabled={isSubmitting}
                onClick={invitation.show}
                data-universes-entry=""
              >
                <PaletteIcon />
                {translate(language, "style.inviteTitle")}
              </button>
            )}
            {styleRevision && (
              <button
                type="button"
                className={styles.collectionAction}
                disabled={isSubmitting}
                onClick={() => void journey!.resume()}
              >
                {translate(language, "hero.changeStyleCancel")}
              </button>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

const SINGLE_COLLECTION: readonly CollectionId[] = [DEFAULT_COLLECTION];
