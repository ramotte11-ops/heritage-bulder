import type { Language } from "@/config/languages";
import { translate } from "@/lib/i18n/translate";
import { BuilderScreen } from "./BuilderScreen";
import { PausePreviewCta } from "./preview/PausePreviewCta";
import { FullReviewEntry } from "./journey/JourneyEntry";
import { BackToSpaceLink } from "./BackToSpaceLink";
import styles from "./GuidedFlowPause.module.css";

interface GuidedFlowPauseProps {
  language: Language;
  /** 0 to 1 — the real engine's progress for this memorial (never 1
   * while steps not yet built are still ahead of the family). */
  progress: number;
  /** QG 003 — `false` for the guest Builder: there is no owner space to
   * return to yet, so neither the body (which promises one) nor the
   * `/owner` link is shown. The way forward is « Voir l'aperçu », which
   * the surrounding `BuilderPreviewHost` places in the chrome. */
  ownerSpace?: boolean;
  /** QG 008 Lot 3 — the authenticated Builder: the resting screen leads to
   * the private Preview as well. */
  openPreview?: boolean;
}

/**
 * Builder continuity mission — the Guided Flow's resting screen.
 *
 * Shown by app/builder/[memorialId]/page.tsx once every step built so
 * far is genuinely behind the family (today: past A13, the Gallery, for
 * `announcement`, past PAGE E for `remembrance`),
 * in place of the old "your memorial still needs to be configured"
 * dead end — which blamed the family for a step (`slug`) no screen asks
 * them for.
 *
 * Deliberately says nothing about what comes next: no publication, no
 * invented step. It confirms the answers are stored
 * (they are — every previous step persisted before routing here) and
 * offers the one real way back: the owner space (/owner), which lists
 * this Owner's memorials and reopens this Builder. When a later mission
 * builds the next step, its own gate is inserted before this screen and
 * the family simply lands there instead.
 *
 * A Server Component: no state, no autosave, nothing to persist.
 */
export function GuidedFlowPause({ language, progress, ownerSpace = true, openPreview = false }: GuidedFlowPauseProps) {
  return (
    <BuilderScreen progress={progress}>
      <div className={styles.copy}>
        <h1 className={styles.title}>{translate(language, "flowPause.title")}</h1>
        {ownerSpace && <p className={styles.body}>{translate(language, "flowPause.body")}</p>}
      </div>
      {/* UX-F — « Publier », wherever the host can publish or lead to it. */}
      <PausePreviewCta preview={openPreview} />
      {/* Chef 03 / O05 — go through every answer again, in order. */}
      <FullReviewEntry />

      {/* Mission 04-G / L1.3 — same link, with « Un instant… » while /owner loads. */}
      {ownerSpace && <BackToSpaceLink language={language} className={styles.link} />}
    </BuilderScreen>
  );
}
