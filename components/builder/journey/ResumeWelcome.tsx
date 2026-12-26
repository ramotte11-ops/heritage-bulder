"use client";

import { useContext, useState } from "react";
import { translate, translateWith } from "@/lib/i18n/translate";
import type { TranslationKey } from "@/lib/i18n/keys";
import { journeySectionForScreen, type JourneyScreenId } from "@/lib/builder/guided-flow/journey";
import { BackToSpaceLink } from "../BackToSpaceLink";
import { BuilderScreen } from "../BuilderScreen";
import { PendingActionLabel } from "../PendingActionLabel";
import { PreviewEntryContext } from "../preview/BuilderPreviewHost";
import { PreviewEntryMessages } from "../preview/PreviewEntry";
import { usePublishAction } from "../preview/use-publish-action";
import { WaitingLink } from "../WaitingLink";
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
 * tribute's stage: the next rubrique while it is being prepared, « Publier »
 * (UX-F) once the path is finished or when a published tribute holds changes
 * to publish, the summary once published. The Preview is reachable from here as soon as the host offers it.
 */
export function ResumeWelcome({
  progress,
  name,
  ownerSpace = true,
}: {
  progress: number;
  name: string | null;
  /** `false` for the guest: no family space, and signing in comes before publishing. */
  ownerSpace?: boolean;
}) {
  const journey = useJourney();
  if (journey === null) return null;
  return <Welcome journey={journey} progress={progress} name={name} ownerSpace={ownerSpace} />;
}

/** The three main intentions; what follows them is a plain link. */
const INTENTIONS = 3;

type ChoiceId = "continue" | "edit" | "reread" | "publish" | "preview";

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
  const { language, snapshot, startReview, lastStep = null } = journey;
  const guard = useGuardedNavigation(journey);
  const preview = useContext(PreviewEntryContext);
  const [summary, setSummary] = useState(false);
  const publish = usePublishAction();
  const stage = snapshot.stage != null && preview?.publishedNow === true ? "published" : (snapshot.stage ?? null);
  const published = stage === "published" || stage === "publishedWithChanges";
  const next = snapshot.current;
  const canContinue = next !== null || lastStep !== null;
  const sectionName = (screen: JourneyScreenId) => translate(language, `journey.section.${journeySectionForScreen(screen)}` as TranslationKey);

  const hints: Record<ChoiceId, string> = {
    continue:
      lastStep !== null
        ? translateWith(language, "resume.continueLast", { section: sectionName(lastStep.screen) })
        : next === null ? "" : translateWith(language, "resume.continueNext", { section: sectionName(next) }),
    edit: translate(language, "resume.editHint"),
    reread: translate(language, "resume.rereadHint"),
    publish: publish?.changes ? translate(language, "resume.previewChangesHint") : "",
    preview: "",
  };
  const labels: Record<ChoiceId, TranslationKey> = {
    continue: published && lastStep === null ? "resume.continuePublished" : "resume.continue",
    edit: "resume.edit",
    reread: "journey.fullReviewStart",
    publish: publish?.label ?? "publish.inviteCta",
    preview: ownerSpace || canContinue ? "resume.previewPublished" : "resume.previewFinishedGuest",
  };
  const run: Record<ChoiceId, () => void> = {
    continue: () => guard.run("continue", (startTransition) => (lastStep === null ? journey.finishReview : lastStep.open)({ startTransition })),
    edit: () => setSummary(true),
    reread: () => guard.run("reread", (startTransition) => startReview!({ startTransition })),
    publish: () => publish?.kind === "publish" && publish.start(),
    preview: () => preview?.open(),
  };

  // The host offers no Preview while the main photo or the ambiance is
  // missing; from then on, it is always one gesture away.
  const canPreview = preview !== null;
  const canReread = startReview !== undefined;
  // UX-G — left in the middle of a rereading or of a change: that screen first.
  const order: readonly ChoiceId[] = lastStep !== null && (published || next === null)
    ? stage === "published" ? ["continue", "edit", "reread", "preview"] : ["publish", "continue", "edit", "reread", "preview"]
    : published
    ? stage === "publishedWithChanges" ? ["publish", "preview", "edit", "reread", "continue"] : ["edit", "reread", "preview", "continue"]
    : canContinue ? ["continue", "edit", "reread", "publish", "preview"] : ["publish", "preview", "edit", "reread"];
  const available: Record<ChoiceId, boolean> = { continue: canContinue, edit: true, reread: canReread, publish: publish !== null, preview: canPreview };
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
          const other = index >= INTENTIONS;
          const pending = guard.activeKey === id || (preview?.busy === true && id === (preview.opening ?? "preview"));
          const className = other ? styles.other : `${styles.choice} ${index === 0 ? styles.primary : ""}`;
          if (id === "publish" && publish?.kind === "signIn") {
            return (
              <li key={id}>
                <WaitingLink className={className} href={publish.href} pendingLabel={translate(language, "common.pleaseWait")} data-resume-choice={id}>
                  <span className={styles.label}>{translate(language, publish.label)}</span>
                </WaitingLink>
              </li>
            );
          }
          return (
            <li key={id}>
              <button
                type="button"
                className={className}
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
                {!other && hints[id] !== "" && <span className={styles.hint}>{hints[id]}</span>}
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
