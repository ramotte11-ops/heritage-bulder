import type { PublicContributionsInitial } from "@/lib/memorial/contributions/public-contribution-types";
import type { AssembledMemorial } from "@/lib/memorial/assembly/assemble-memorial";

/**
 * 13-L6 R11 — « un hommage, un contenu, plusieurs habillages ».
 *
 * L'aperçu privé (et la comparaison de collection) d'un hommage DÉJÀ PUBLIÉ
 * montre ses contributions RÉELLES, jamais la démonstration M7 : elles sont
 * lues par la lecture publique en vigueur (`loadPublicContributionsInitial`,
 * même moteur et mêmes règles que la page `/hommage/[slug]` — hommage
 * public, contributions publiées, catégories en vigueur, médias prêts).
 * Aucune contribution en attente, masquée ou refusée ne peut donc y figurer,
 * et rien n'est écrit : pas de dépôt depuis l'aperçu.
 *
 * Un hommage jamais publié n'a pas de contribution : l'aperçu garde la
 * démonstration M7 (O10), marquée « aperçu ».
 */
export interface PreviewContributions {
  slug: string;
  initial: PublicContributionsInitial | null;
}

export interface PreviewContributionsSource {
  slug: string | null;
  firstPublishedAt: string | null;
}

interface PreviewContributionsOptions {
  publicReadReady: boolean;
  read: (slug: string) => Promise<PublicContributionsInitial | null>;
}

/** Vrai si l'hommage a des contributions réelles à lire (déjà publié, lecture publique prête). */
function sourceHasRealContributions(source: PreviewContributionsSource, publicReadReady: boolean): source is { slug: string; firstPublishedAt: string } {
  return publicReadReady && source.slug !== null && source.slug !== "" && source.firstPublishedAt !== null;
}

function assemblyShowsContributions(assembled: AssembledMemorial): boolean {
  return assembled.status === "assembled" && assembled.sections.some((s) => s.rendererKey === "ContributionsV1Section");
}

/** Vrai si l'aperçu doit lire les contributions réelles plutôt que la démonstration. */
export function previewReadsRealContributions(source: PreviewContributionsSource, assembled: AssembledMemorial, publicReadReady: boolean): source is { slug: string; firstPublishedAt: string } {
  return sourceHasRealContributions(source, publicReadReady) && assemblyShowsContributions(assembled);
}

/**
 * 13-L6 R13 — la lecture démarre dès que l'hommage est connu, EN PARALLÈLE de
 * l'assemblage (signature des médias), au lieu de s'ajouter à la fin. Elle ne
 * lit que des données publiques ; son résultat n'est rendu que si
 * l'assemblage dessine bien la rubrique (`settle`). Une lecture en échec rend
 * `initial: null` : la rubrique n'est alors pas dessinée, comme sur la page
 * publique — jamais de démonstration à la place du contenu réel.
 */
export function startPreviewContributions(
  source: PreviewContributionsSource,
  options: PreviewContributionsOptions,
): { settle: (assembled: AssembledMemorial) => Promise<PreviewContributions | undefined> } {
  if (!sourceHasRealContributions(source, options.publicReadReady)) {
    return { settle: async () => undefined };
  }
  const slug = source.slug;
  // Jamais de rejet non observé : un retour anticipé de l'action ne lit pas ce résultat.
  const pending: Promise<PublicContributionsInitial | null> = (async () => {
    try {
      return await options.read(slug);
    } catch {
      return null;
    }
  })();
  return {
    settle: async (assembled) => (assemblyShowsContributions(assembled) ? { slug, initial: await pending } : undefined),
  };
}

/** Les contributions réelles de l'aperçu, ou `undefined` (démonstration). */
export async function loadPreviewContributions(
  source: PreviewContributionsSource,
  assembled: AssembledMemorial,
  options: PreviewContributionsOptions,
): Promise<PreviewContributions | undefined> {
  if (!previewReadsRealContributions(source, assembled, options.publicReadReady)) return undefined;
  return startPreviewContributions(source, options).settle(assembled);
}
