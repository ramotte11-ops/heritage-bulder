import { stepRuntimeStatus, type FlowDefinition, type FlowState, type StepDefinition, type StepRecord } from "./engine";
import { STEP_WEIGHTS } from "./progress-weights";

/**
 * Mission 025 — the canonical UX-A step configuration for a human
 * (`person`) memorial, as validated at GATE UX-A. This is the ONE file
 * that knows what "T03" or "announcement" mean; `engine.ts` never does
 * (see that file's own docstring) — this is deliberately the seam a
 * future Pet flow's own config would replace, reusing every engine
 * function unchanged.
 *
 * Mission 025 builds ONLY this configuration and the engine that reads
 * it — never the screens, never the per-step content model, never
 * validations, never persistence wiring. See this file's closing note
 * for exactly why persistence wiring is out of scope, not merely
 * deferred by convenience.
 */

/**
 * B02-L2 — one single HERITAGE route. The editorial-context choice (T02)
 * and the "Mémoire & Hommage" branch (M01-M06, never built) are gone: the
 * death notice is decided by A00 alone. A draft that still stores an
 * M01-M06 record keeps it (flow-state.ts never deletes unknown keys); it
 * is simply no longer read.
 */
export const STEP_IDS = [
  // Tronc commun
  "T03",
  "T04",
  "T05",
  // A00 — "Souhaitez-vous préparer une annonce de décès ?", after the short
  // phrase and before the photo (UX-C).
  "A00",
  "T06",
  "T07",
  "T08",
  // Annonce (A01-A03, only when A00 = yes), cérémonie, repères, fiche, galerie
  "A01",
  "A02",
  "A03",
  "A04",
  "A05",
  "A06",
  "A07",
  // A14 — « Le déroulement de la cérémonie » (Cérémonie V2), at its
  // validated place between A07 and A08.
  "A14",
  "A08",
  "A09",
  "A10",
  "A11",
  "A12",
  "A13",
  // M7 — A15 « Contributions des proches », après la Galerie (ordre des
  // rubriques : Galerie → Offrandes, sans étape → Contributions). Ajoutée
  // en fin de section : l'ordre des étapes existantes est inchangé.
  "A15",
  // VID-06 — A16 « Vos souvenirs en vidéo », après les Contributions des
  // proches (ordre produit : Offrandes → Contributions → Vidéo). Ajoutée en
  // fin de section : l'ordre des étapes existantes est inchangé.
  "A16",
  // 07-MUSIQUE — A17 « La chanson de sa vie », facultative, après la vidéo.
  // Ajoutée en fin de section : l'ordre des étapes existantes est inchangé.
  "A17",
  // Tronc final commun
  "P01",
  "P04",
  "V02",
  "V03",
  "V04",
] as const;

export type StepId = (typeof STEP_IDS)[number];

/**
 * `"common"` = identity, A00 and the Hero (T03-T08); `"announcement"` =
 * the tribute's own sections (A01-A13 — the historical group name, kept
 * so the step ids keep their meaning); `"final"` = P01-V04. All three
 * are always active: there is one route, and per-step `isApplicable`
 * predicates decide what applies.
 */
export type StepGroup = "common" | "announcement" | "final";

export type HumanStepDefinition = StepDefinition<StepId, StepGroup>;
export type HumanFlowState = FlowState<StepId>;

/**
 * A04's own conceptual answer values (mission brief section 6). Not
 * exported as part of any wider "answer" type — the engine treats
 * `StepRecord.answer` as an opaque string, and this is simply what A05-
 * A08's `isApplicable` below compares it against.
 */
export const A04_ANSWERS = ["yes", "undecided", "no"] as const;
export type A04Answer = (typeof A04_ANSWERS)[number];

const isA04AnsweredYes = (state: HumanFlowState): boolean => state.A04?.answer === "yes";

/**
 * C5 — A14 « Le déroulement de la cérémonie » follows the same route
 * condition as A05-A08: it exists only when A04 was answered "yes".
 * Historical content is preserved when that answer later changes.
 */
export const isA14InRoute = isA04AnsweredYes;

/**
 * A00's own answer values: "yes" | "no" | "later". "yes"/"no" are
 * recorded `completed`, "later" is recorded `skipped` (the family chose
 * to decide later — never re-proposed automatically, still changeable).
 */
export const A00_ANSWERS = ["yes", "no", "later"] as const;
export type A00Answer = (typeof A00_ANSWERS)[number];

/**
 * A00's resolved record. An explicit record always wins. A draft that
 * has none but already validated an announcement (A01 completed — only
 * ever written inside the announcement steps) is read as "yes": the
 * family wrote and confirmed one before A00 existed. Read-time only,
 * never written back by itself.
 */
export function resolveA00Record(state: HumanFlowState): StepRecord | undefined {
  if (state.A00) return state.A00;
  if (state.A01?.status === "completed") return { status: "completed", answer: "yes" };
  return undefined;
}

/** A00 is part of the route unless the draft predates it and already
 * validated its announcement: that family is never asked (their "yes"
 * is derived), so the step is simply not applicable to them. */
const isA00Applicable = (state: HumanFlowState): boolean =>
  !(state.A00 === undefined && state.A01?.status === "completed");

/** Is the death notice part of this memorial right now? Only an A00
 * resolved to "yes". Hidden notice data is never deleted — the
 * announcement steps simply stop being applicable. */
export const isAnnouncementVisible = (state: HumanFlowState): boolean => {
  const record = resolveA00Record(state);
  return record?.status === "completed" && record.answer === "yes";
};

/**
 * Chef 03 / O03 — « Traditions & repères » no longer depends on A00 in the
 * Builder (PO decision): A09 is part of every family's route, whatever
 * the A00 answer.
 *
 * Publication stays protected, because a published page is recomposed
 * with the CURRENT rules: before O03, Traditions existed in a memorial
 * only when A00 = "yes", and snapshots published with A00 ≠ "yes" may
 * still hold repères that were never shown. Those must never appear by
 * themselves. So, outside A00 = "yes", the rubrique becomes relevant for
 * the memorial only once the family has explicitly CONFIRMED its repères
 * under the new rule — and only the repères it confirmed: A09's own
 * « Continuer » (`commitA09`) records, as its `answer`, this prefix
 * followed by a fingerprint of the repères as they stood at the click
 * (the A03 mechanism: `traditionsConfirmationAnswer`, traditions-step.ts).
 * Any later, unconfirmed change makes the fingerprint stop matching.
 * « Passer cette étape » (`skipA09`) never creates nor renews it, and
 * merely reopening the screen or editing a repère writes nothing here.
 */
export const A09_CONFIRMATION_PREFIX = "independent:";

/**
 * May « Traditions & repères » be part of the MEMORIAL (composition,
 * Preview, public page)? A00 = "yes" — the rule every memorial published
 * before O03 was composed with, unchanged — or an explicit O03
 * confirmation that matches the repères present (`confirmed`, computed
 * from the content by `isTraditionsConfirmed`). Whether the family is
 * OFFERED the step in the Builder is a different question: always (A09
 * has no `isApplicable`).
 */
export const isTraditionsRelevant = (state: HumanFlowState, confirmed: boolean): boolean =>
  isAnnouncementVisible(state) || confirmed;

/**
 * The full UX-A step list, in canonical order — this array's order IS
 * the route order (same convention as `config/sections.ts`'s
 * `EDITORIAL_CONTEXT_SECTIONS`), before any applicability filtering.
 *
 * T09, T10, P02, P03 and V01 are deliberately ABSENT: they were
 * officially removed as standalone screens at GATE UX-A (mission brief
 * section 8) — not an oversight, a durable guard in human-
 * steps.test.ts checks they never silently reappear.
 */
export const STEPS: readonly HumanStepDefinition[] = [
  // --- Tronc commun ---
  { id: "T03", group: "common", required: true, skippable: false },
  { id: "T04", group: "common", required: false, skippable: true },
  { id: "T05", group: "common", required: false, skippable: true },
  // A00 sits between the short phrase (T05) and the photo (T06), asked of
  // every family whatever its historical editorial context.
  { id: "A00", group: "common", required: false, skippable: true, isApplicable: isA00Applicable },
  { id: "T06", group: "common", required: true, skippable: false },
  // T07 (crop) has no isApplicable of its own tied to T06: both are
  // required and non-skippable, always in the common trunk, so T07 is
  // always applicable exactly when T06 is — "OBLIGATOIRE après photo"
  // (mission brief section 5) is a statement about ORDER (it comes
  // right after T06 in this array), not an extra applicability
  // condition to model.
  { id: "T07", group: "common", required: true, skippable: false },
  // Hero: structurally common (always exists, always required, never
  // skippable) even though its editorial rendering differs between
  // Announcement and Memory — that rendering choice belongs to a
  // future UI mission, not to this engine (mission brief section 5's
  // "Hero commun structurellement; Hero Annonce et Hero Mémoire
  // différents éditorialement").
  { id: "T08", group: "common", required: true, skippable: false },

  // --- Branche Announcement ---
  // A01-A03 (the death notice itself): applicable only when A00
  // resolves to "yes". "no" and "later" leave them out of the route —
  // their content and records are kept, never cleared.
  { id: "A01", group: "announcement", required: true, skippable: false, isApplicable: isAnnouncementVisible },
  { id: "A02", group: "announcement", required: false, skippable: true, isApplicable: isAnnouncementVisible },
  { id: "A03", group: "announcement", required: true, skippable: false, isApplicable: isAnnouncementVisible },
  { id: "A04", group: "announcement", required: true, skippable: false },
  // A05-A08: applicable only once A04 has actually been answered "yes"
  // (mission brief section 6) — "undecided" and "no" are both complete,
  // valid answers that leave these four inapplicable for now. If A04
  // later changes to "yes", these become applicable again automatically
  // (isStepApplicable re-reads `state` every call — no cached route).
  { id: "A05", group: "announcement", required: false, skippable: true, isApplicable: isA04AnsweredYes },
  { id: "A06", group: "announcement", required: false, skippable: true, isApplicable: isA04AnsweredYes },
  { id: "A07", group: "announcement", required: false, skippable: true, isApplicable: isA04AnsweredYes },
  { id: "A14", group: "announcement", required: false, skippable: true, isApplicable: isA14InRoute },
  { id: "A08", group: "announcement", required: false, skippable: true, isApplicable: isA04AnsweredYes },
  // A09 (Traditions & repères) — Chef 03 / O03: independent of A00 (PO
  // decision), part of every family's route. Whether it may appear in
  // the memorial is `isTraditionsRelevant` (section-selection.ts).
  { id: "A09", group: "announcement", required: false, skippable: true },
  { id: "A10", group: "announcement", required: false, skippable: true },
  { id: "A11", group: "announcement", required: false, skippable: true },
  { id: "A12", group: "announcement", required: false, skippable: true },
  { id: "A13", group: "announcement", required: false, skippable: true },
  { id: "A15", group: "announcement", required: false, skippable: true },
  { id: "A16", group: "announcement", required: false, skippable: true },
  { id: "A17", group: "announcement", required: false, skippable: true },

  // --- Tronc final commun ---
  { id: "P01", group: "final", required: false, skippable: true },
  { id: "P04", group: "final", required: false, skippable: true },
  { id: "V02", group: "final", required: true, skippable: false },
  { id: "V03", group: "final", required: true, skippable: false },
  // V04 (Publish/share): required in the sense that publishing needs it
  // done, but the family can leave a draft unpublished and come back —
  // modeled as simply `required + not skippable`, exactly like V02/V03.
  // No special "deferred" status is needed: an unpublished memorial
  // just has V04 sitting at "incomplete", which is already precisely
  // what `firstIncompleteStep` resumes to — the mission brief's own
  // "conserver le brouillon et revenir plus tard" falls out of the
  // existing incomplete/complete model for free.
  { id: "V04", group: "final", required: true, skippable: false },
];

/**
 * The single HERITAGE route as the generic engine's `FlowDefinition`:
 * every group active, applicability decided step by step (A00, A04).
 * Takes no editorial context — B02-L2 removed that choice; the column
 * stays in the database as historical data only.
 */
export function humanFlowDefinition(): FlowDefinition<StepId, StepGroup> {
  return {
    steps: STEPS,
    activeGroups: ["common", "announcement", "final"],
  };
}

/**
 * UX-B — 0 to 1, weighted (progress-weights.ts).
 *
 * A step counts once treated, answered or passed alike — or once the
 * family's own answer (A00, A04) takes it off the route. The steps behind a
 * question not answered yet simply remain to do, so answering « Oui » never
 * moves the bar back and « Non » moves it on. Reads the records only:
 * looking at a screen again changes nothing. 1 exactly when nothing is left.
 */
export function builderProgress(state: HumanFlowState): number {
  const flow = humanFlowDefinition();
  let total = 0;
  let treated = 0;
  for (const step of flow.steps) {
    const weight = STEP_WEIGHTS[step.id];
    if (weight === undefined) continue;
    total += weight;
    if (isStepBehind(step, flow, state)) treated += weight;
  }
  return treated / total;
}

function isStepBehind(
  step: HumanStepDefinition,
  flow: FlowDefinition<StepId, StepGroup>,
  state: HumanFlowState,
): boolean {
  if (step.isApplicable && !step.isApplicable(state)) {
    if (step.isApplicable === isAnnouncementVisible) return resolveA00Record(state) !== undefined;
    if (step.isApplicable === isA04AnsweredYes) return state.A04 !== undefined;
    return true;
  }
  return stepRuntimeStatus(step, flow, state) !== "incomplete";
}

/**
 * ## Why persistence wiring is out of scope for Mission 025 — not just deferred
 *
 * `HumanFlowState` (`FlowState<StepId>`) is what every function above
 * consumes, but nothing in this codebase produces a real one yet, and
 * that is deliberate rather than an oversight to fix later in this same
 * mission:
 *
 *   - `types/memorial.ts`'s `MemorialContent` is keyed by
 *     `config/sections.ts`'s `SectionId` (`hero`, `deathNotice`,
 *     `story`, ...) — Mission 001's older, still-live section-toggle
 *     model for the demo Builder, a completely different id space from
 *     UX-A's `StepId` (`T03`, `A04`, `M01`, ...). Recording a real T03-
 *     V04 answer or an explicit skip marker means deciding THAT
 *     content's shape — exactly the "ne pas inventer les champs DB de
 *     T03-V04" the mission brief forbids this mission from doing.
 *   - The underlying column it would live in
 *     (`memorial_drafts.content`, read/written today by
 *     `lib/adapters/draft-repository.ts`) is already a schema-flexible
 *     JSON blob — storing a `{ status: "skipped" }` marker per step
 *     needs no new migration, no new grant, no new table once that
 *     content shape exists. That is exactly why this mission reports no
 *     STOP under section 3: the existing mechanism is verified
 *     structurally sufficient, and there is nothing to STOP over.
 *   - What genuinely cannot be decided yet is HOW each future step
 *     derives its own `"completed"` vs `"skipped"` vs untouched from
 *     that future content — that depends on each step's own real data
 *     (a name, a date, a photo, ...), which later missions define one
 *     screen at a time. This module's contract (`FlowState`) is the
 *     stable seam those missions build against; it does not need to
 *     change when they do.
 */
