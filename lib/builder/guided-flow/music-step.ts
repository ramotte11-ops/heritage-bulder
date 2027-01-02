import type { MemorialContent } from "@/types/memorial";
import { readHero } from "@/lib/memorial/hero";
import { readSongReference } from "@/lib/memorial/music/song-content";
import { readGuidedFlowState, writeGuidedFlowState } from "./flow-state";
import { resolveHeroFlowState } from "./hero-step";
import { builderProgress } from "./human-steps";
import { isA16Resolved } from "./video-step";

/**
 * 07-MUSIQUE — A17 « La chanson de sa vie » : une seule chanson, facultative.
 *
 * Même discipline que A16 (`video-step.ts`) : l'étape vient après la vidéo,
 * jusqu'à ce que son propre `StepRecord` existe ; elle se rouvre depuis « Mon
 * parcours ». La chanson elle-même (`content.music`) est enregistrée par
 * l'écran dès sa confirmation : ici, seulement l'étape.
 *  - « Continuer » : `completed` s'il y a une chanson, `skipped` sinon ;
 *  - « Passer cette étape » : `skipped`, sans effet sur la publication.
 */

export function isA17Resolved(content: MemorialContent): boolean {
  const status = readGuidedFlowState(content).A17?.status;
  return status === "completed" || status === "skipped";
}

/** Après la vidéo (A16), jusqu'à ce que A17 ait été traitée une fois. */
export function needsA17(content: MemorialContent): boolean {
  return isA16Resolved(content) && !isA17Resolved(content);
}

export function musicStepProgress(content: MemorialContent): number {
  return builderProgress(resolveHeroFlowState(content, readHero(content)));
}

/** L'étape est derrière la famille, avec ou sans chanson. */
export function commitA17(content: MemorialContent): MemorialContent {
  const status = readSongReference(content) === null ? "skipped" : "completed";
  return writeGuidedFlowState(content, { ...readGuidedFlowState(content), A17: { status } });
}

/**
 * Invité : la chanson se choisit une fois l'hommage enregistré. « Continuer »
 * remet l'étape à plus tard : elle sera proposée dans l'espace de la famille
 * (`buildTransferredContent`). « Passer cette étape » reste un vrai choix.
 */
export function postponeA17(content: MemorialContent): MemorialContent {
  return writeGuidedFlowState(content, { ...readGuidedFlowState(content), A17: { status: "skipped", answer: "later" } });
}

/** Au transfert du brouillon invité : l'étape remise à plus tard redevient à faire. */
export function reopenPostponedA17(content: MemorialContent): MemorialContent {
  const { A17, ...others } = readGuidedFlowState(content);
  return A17?.answer === "later" ? writeGuidedFlowState(content, others) : content;
}
