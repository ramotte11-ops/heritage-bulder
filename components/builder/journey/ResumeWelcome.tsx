"use client";

import { useContext, useState } from "react";
import { translate, translateWith } from "@/lib/i18n/translate";
import type { TranslationKey } from "@/lib/i18n/keys";
import { journeySectionForScreen } from "@/lib/builder/guided-flow/journey";
import { BackToSpaceLink } from "../BackToSpaceLink";
import { BuilderScreen } from "../BuilderScreen";
import { PendingActionLabel } from "../PendingActionLabel";
import { PreviewEntryContext } from "../preview/BuilderPreviewHost";
import { PreviewEntryMessages } from "../preview/PreviewEntry";
import pauseStyles from "../GuidedFlowPause.module.css";
import { JourneyPanel, PendingConfirm, useGuardedNavigation } from "./JourneyEntry";
import { useJourney, type JourneyNavigation } from "./journey-context";
import styles from "./ResumeWelcome.module.css";

/**
 * UX-B — the welcome of a family that comes back to a tribute it has
 * started: continue, edit, reread. Shown on a voluntary return only (the
 * family space, the guest coming back to `/creer`), never on a reload.
 *
 * It asks nothing and writes nothing. What it offers first follows the
 * tribute's stage: the next rubrique while it is being prepared, the
 * Preview (where « Publier » lives) once the path is finished or when a
 * published tribute holds changes to publish, the summary once published.
 */
export function ResumeWelcome({
  progress,
  name,
  ownerSpace = true,
}: {
  progress: number;
  name: string | null;
  /** `false` for the guest: no family space, and nothing to publish yet. */
  ownerSpace?: boolean;
}) {
  const journey = useJourney();
  if (journey === null) return null;
  return <Welcome journey={journey} progress={progress} name={name} ownerSpace={ownerSpace} />;
}

type ChoiceId = "continue" | "edit" | "reread" | "preview";

function Welcome({
  journey,
  progress,
  name,
  ownerSpace,
}: {
  journey: JourneyNavigation;
  progress: number;
  name: string | null;
  ownerSpace: boolean;
}) {
  const { language, snapshot, startReview } = journey;
  const guard = useGuardedNavigation(journey);
  const preview = useContext(PreviewEntryContext);
  const [summary, setSummary] = useState(false);
  const stage = snapshot.stage ?? null;
  const published = stage === "published" || stage === "publishedWithChanges";
  const next = snapshot.current;

  const hints: Record<ChoiceId, string> = {
    continue:
      next === null
        ? ""
        : translateWith(language, "resume.continueNext", {
            section: translate(language, `journey.section.${journeySectionForScreen(next)}` as TranslationKey),
          }),
    edit: translate(language, "resume.editHint"),
    reread: translate(language, "resume.rereadHint"),
    preview: translate(
      language,
      stage === "publishedWithChanges"
        ? "resume.previewChangesHint"
        : published ? "resume.previewPublishedHint" : "resume.previewFinishedHint",
    ),
  };
  const labels: Record<ChoiceId, TranslationKey> = {
    continue: published ? "resume.continuePublished" : "resume.continue",
    edit: "resume.edit",
    reread: "journey.fullReviewStart",
    preview:
      stage === "publishedWithChanges"
        ? "resume.previewChanges"
        : published ? "resume.previewPublished" : ownerSpace ? "resume.previewFinished" : "resume.previewFinishedGuest",
  };
  const run: Record<ChoiceId, () => void> = {
    continue: () => guard.run("continue", (startTransition) => journey.finishReview({ startTransition })),
    edit: () => setSummary(true),
    reread: () => guard.run("reread", (startTransition) => startReview!({ startTransition })),
    preview: () => preview?.open(),
  };

  // The Preview is not offered while the main photo or the ambiance is
  // missing: the summary then leads to them.
  const canPreview = preview !== null && stage !== "preparing";
  const canContinue = next !== null;
  const canReread = startReview !== undefined;
  const order: readonly ChoiceId[] = published
    ? stage === "publishedWithChanges" ? ["preview", "edit", "reread", "continue"] : ["edit", "reread", "preview", "continue"]
    : canContinue ? ["continue", "edit", "reread"] : ["preview", "edit", "reread"];
  const available: Record<ChoiceId, boolean> = { continue: canContinue, edit: true, reread: canReread, preview: canPreview };
  const choices = order.filter((id) => available[id]);

  return (
    <BuilderScreen progress={progress} nav={false}>
      <div className={pauseStyles.copy}>
        {stage !== null && (
          <p className={styles.stage} data-tribute-stage={stage}>
            {translate(language, `tribute.stage.${stage}`)}
          </p>
        )}
        <h1 className={pauseStyles.title}>
          {name === null ? translate(language, "resume.title") : translateWith(language, "resume.titleNamed", { name })}
        </h1>
        <p className={pauseStyles.body}>{translate(language, "resume.saved")}</p>
      </div>

      <ul className={styles.choices}>
        {choices.map((id, index) => {
          const pending = guard.activeKey === id || (id === "preview" && preview?.busy === true);
          return (
            <li key={id}>
              <button
                type="button"
                className={`${styles.choice} ${index === 0 ? styles.primary : ""}`}
                data-resume-choice={id}
                onClick={run[id]}
                disabled={guard.busy || preview?.busy === true}
                aria-busy={pending || undefined}
                aria-haspopup={id === "edit" ? "dialog" : undefined}
              >
                <span className={styles.label}>
                  <PendingActionLabel pending={pending} pendingLabel={translate(language, "common.pleaseWait")}>
                    {translate(language, labels[id])}
                  </PendingActionLabel>
                </span>
                {hints[id] !== "" && <span className={styles.hint}>{hints[id]}</span>}
              </button>
            </li>
          );
        })}
      </ul>

      {guard.waiting && <PendingConfirm journey={journey} onStay={guard.stay} onLeave={guard.leave} />}
      {guard.failed && (
        <p role="alert" className={styles.error}>
          {translate(language, "journey.saveFailed")}
        </p>
      )}
      <PreviewEntryMessages />
      {ownerSpace && <BackToSpaceLink language={language} className={pauseStyles.link} />}
      {summary && <JourneyPanel journey={journey} onClose={() => setSummary(false)} />}
    </BuilderScreen>
  );
}
