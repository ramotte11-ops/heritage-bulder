"use client";

import { useState } from "react";
import { artisticIdentity, type ArtisticIdentity } from "@/config/artistic-catalogue";
import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import { ArrivingImage } from "@/components/feedback/ArrivingImage";
import { WaitingLine } from "@/components/feedback/WaitingLine";
import { ArtisticHero } from "@/components/memorial/hero/ArtisticHero";
import { translate } from "@/lib/i18n/translate";
import { shownVariant, type ArtisticTrial } from "@/lib/memorial/artistic-trial";
import type { ArtisticTrialData, HeroCrops } from "@/lib/memorial/artistic-trial-port";
import type { HeroCropImageSize } from "@/lib/memorial/hero-crop-geometry";
import type { HeroCrop } from "@/types/hero";
import { DEFAULT_CROP, HeroCropTool } from "../HeroCropStep";
import cropStyles from "../HeroCropStep.module.css";
import { HeroEnlarge, HeroGlance } from "../HeroGlance";
import { DraftConflictNotice } from "../DraftConflictNotice";
import { PendingActionLabel } from "../PendingActionLabel";
import { TributeScope } from "../TributeScope";
import { AmbianceChoice } from "./StyleOptions";
import styles from "./style.module.css";

/** `save`: verified, nothing is stored. `unsure`: no answer came, and what is
 * stored could not be proven unchanged. `draft`: the tribute itself changed elsewhere — the Builder's own notice. */
export type TrialProblem = "save" | "unsure" | "conflict" | "draft" | null;

const PROBLEM_TEXT = { save: "style.saveFailed", unsure: "style.saveUnsure", conflict: "style.conflict" } as const;

/**
 * UX-H03 — a creation with the family's own photo, name, dates and words,
 * drawn by the renderer of the public page. Nothing is written here: « Choisir
 * cette création » is the only confirmation.
 */
export function StyleTrial({
  language,
  identities,
  trial,
  data,
  failed,
  crops,
  busy,
  problem,
  onRetryLoad,
  onAmbiance,
  onOther,
  onAdjust,
  onBrowse,
  onChoose,
  onReload,
  onVerify,
}: {
  language: Language;
  identities: readonly ArtisticIdentity[];
  trial: ArtisticTrial;
  data: ArtisticTrialData | null;
  failed: boolean;
  crops: HeroCrops;
  busy: boolean;
  problem: TrialProblem;
  onRetryLoad: () => void;
  onAmbiance: (variant: SkinVariant) => void;
  onOther: (identity: ArtisticIdentity) => void;
  /** Absent where the screen underneath is the photo's own. */
  onAdjust?: () => void;
  /** Absent with a single universe. */
  onBrowse?: () => void;
  onChoose: () => void;
  onReload: () => void;
  onVerify: () => void;
}) {
  const shown = artisticIdentity(trial.shownIdentity);
  const variant = shownVariant(trial);
  // Until what is stored is known, nothing else can be tried or confirmed.
  const unsure = problem === "unsure";
  const other = unsure ? undefined : identities.find((entry) => entry.universe === shown.universe && entry.id !== shown.id);

  if (data === null) {
    return (
      <div className={styles.waiting}>
        {failed ? (
          <>
            <p role="alert" className={styles.error}>
              {translate(language, "style.loadFailed")}
            </p>
            <button type="button" className={styles.secondary} onClick={onRetryLoad} data-style-retry="">
              {translate(language, "autosave.retry")}
            </button>
          </>
        ) : (
          <>
            <p role="status">{translate(language, "preview.loading")}</p>
            <WaitingLine className={styles.waitingLine} />
          </>
        )}
      </div>
    );
  }

  const hero = (
    <TributeScope>
      <ArtisticHero
        identity={shown.id}
        skinVariant={variant}
        hero={data.hero}
        photo={{
          readUrl: data.photoUrl,
          crop: crops.intemporel,
          ...(crops.epure === null ? {} : { cropsBySkin: { epure: crops.epure } }),
        }}
        language={language}
      />
    </TributeScope>
  );

  return (
    <>
      {shown.ambiances.length > 1 && (
        <div className={styles.ambiance}>
          <AmbianceChoice language={language} identity={shown} value={variant} disabled={busy || unsure} onChange={onAmbiance} />
        </div>
      )}
      <div className={styles.stage} data-style-stage={shown.id} data-style-variant={variant}>
        <HeroGlance>{hero}</HeroGlance>
      </div>
      <div className={styles.actions}>
        {problem === "draft" && <DraftConflictNotice language={language} />}
        {(problem === "save" || problem === "unsure" || problem === "conflict") && (
          <div role="alert" className={styles.problem} data-style-problem={problem}>
            <p>{translate(language, PROBLEM_TEXT[problem])}</p>
            {problem === "conflict" && (
              <button type="button" className={styles.quiet} disabled={busy} onClick={onReload} data-style-reload="">
                {translate(language, "style.reload")}
              </button>
            )}
            {problem === "unsure" && (
              <button type="button" className={styles.quiet} disabled={busy} onClick={onVerify} data-style-verify="">
                {translate(language, "style.verify")}
              </button>
            )}
          </div>
        )}
        <div className={styles.mainActions}>
          {(problem === null || problem === "save") && (
            <button type="button" className={styles.primary} disabled={busy} aria-busy={busy || undefined} onClick={onChoose} data-style-choose="">
              <PendingActionLabel pending={busy} pendingLabel={translate(language, "autosave.saving")}>
                {translate(language, "style.choose")}
              </PendingActionLabel>
            </button>
          )}
          {other !== undefined && (
            <button type="button" className={styles.secondary} disabled={busy} onClick={() => onOther(other)} data-style-other={other.id}>
              {translate(language, "style.other")}
            </button>
          )}
        </div>
        <div className={styles.quietActions}>
          <HeroEnlarge language={language} className={styles.quiet}>
            {hero}
          </HeroEnlarge>
          {!unsure && onAdjust !== undefined && (
            <button type="button" className={styles.quiet} disabled={busy} onClick={onAdjust} data-style-adjust="">
              {translate(language, "hero.revealAdjustPhoto")}
            </button>
          )}
          {!unsure && onBrowse !== undefined && (
            <button type="button" className={styles.quiet} disabled={busy} onClick={onBrowse} data-style-browse="">
              {translate(language, "style.allUniverses")}
            </button>
          )}
        </div>
      </div>
    </>
  );
}

/**
 * UX-H05 — « Ajuster la photo »: T07's own tool, for the collection on trial.
 * The framing stays in the trial; only its confirmation records it.
 */
export function StyleCrop({
  language,
  identity,
  photoUrl,
  initial,
  onApply,
  onCancel,
}: {
  language: Language;
  identity: ArtisticIdentity;
  photoUrl: string;
  initial: HeroCrop | null;
  onApply: (crop: HeroCrop) => void;
  onCancel: () => void;
}) {
  const collection = identity.family === "epure" ? "epure" : "intemporel";
  const [crop, setCrop] = useState<HeroCrop>(initial ?? DEFAULT_CROP[collection]);
  const [imageSize, setImageSize] = useState<HeroCropImageSize>({ naturalWidth: 0, naturalHeight: 0 });
  return (
    <div className={styles.crop}>
      <p className={styles.intro}>{translate(language, "hero.cropSubtitle")}</p>
      <HeroCropTool
        language={language}
        collection={collection}
        crop={crop}
        imageSize={imageSize}
        disabled={false}
        double={false}
        renderImage={(geometry) => (
          <ArrivingImage
            src={photoUrl}
            alt={translate(language, "hero.photoAlt")}
            className={cropStyles.image}
            draggable={false}
            onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => setImageSize({ naturalWidth, naturalHeight })}
            style={{
              left: `${geometry.leftPercent}%`,
              top: `${geometry.topPercent}%`,
              width: `${geometry.widthPercent}%`,
              height: `${geometry.heightPercent}%`,
            }}
          />
        )}
        onChange={setCrop}
        onReset={() => setCrop(DEFAULT_CROP[collection])}
      />
      <div className={styles.menuActions}>
        <button type="button" className={styles.primary} onClick={() => onApply(crop)} data-style-apply-crop="">
          {translate(language, "style.applyCrop")}
        </button>
        <button type="button" className={styles.quiet} onClick={onCancel} data-style-cancel-crop="">
          {translate(language, "hero.changeStyleCancel")}
        </button>
      </div>
    </div>
  );
}
