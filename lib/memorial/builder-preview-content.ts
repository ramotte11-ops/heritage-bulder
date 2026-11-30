import type { SectionId } from "@/config/sections";
import type { MemorialContent } from "@/types/memorial";
import { inspectGallery } from "@/lib/memorial/gallery-content";
import { FREE_PUBLICATION_GALLERY_LIMIT } from "@/lib/memorial/publication-policy";
import { readHiddenSections } from "@/lib/memorial/section-visibility";
import { inspectVideoContent } from "@/lib/memorial/video/video-content";
import type { AssembledMemorial } from "@/lib/memorial/assembly/assemble-memorial";
import type { AssembledSection } from "@/lib/memorial/assembly/renderer-adapters";

/**
 * VID-15 — le contenu que l'APERÇU DU BUILDER assemble, distinct de celui que
 * « Publier » publie.
 *
 * La projection de publication (`computePublicationPreview` →
 * `projectMemorialPublication`) reste la seule vérité de ce qui sera publié :
 * son contenu, son empreinte et ses contrôles serveur ne sont jamais
 * modifiés ici. L'aperçu, lui, sert à découvrir l'hommage en préparation :
 * pour un hommage en offre GRATUITE, il y réintroduit la rubrique vidéo
 * préparée (descriptions seulement : identifiants, titres, durées), marquée
 * « aperçu seulement » parce qu'elle ne sera publiée qu'avec l'hommage
 * complet.
 *
 * - offre complète : la projection, telle quelle (la vidéo et toute la
 *   galerie y sont déjà) ;
 * - offre gratuite : la projection + `video` du brouillon, si elle est
 *   lisible, non vide, et que la famille ne l'a pas masquée ;
 * - offre gratuite, galerie de plus de six photographies (Chef 10, lot
 *   10-A — doctrine PO : la préparation et l'aperçu sont indépendants des
 *   restrictions commerciales de publication) : la galerie COMPLÈTE du
 *   brouillon, dans l'ordre du Builder, à la place de la sélection publiée.
 *   La scène A13 montre alors les six premières photographies et son CTA
 *   (`gallery.seeMoreMemories`) ouvre l'album de toutes. Aucune mention n'est
 *   ajoutée : la galerie est publiée (au plus six photographies, choisies
 *   dans « La dernière page »), elle n'est pas « aperçu seulement ». La
 *   condition est exactement celle qui fait proposer la sélection
 *   (`planGallery`, lib/memorial/publication-preview.ts) : chaque fois que
 *   l'aperçu montre plus que la publication, le sélecteur est affiché et le
 *   récapitulatif C annonce la sélection, jamais le nombre prévisualisé. Une
 *   galerie absente de la projection (masquée par la famille) n'est jamais
 *   réintroduite ;
 * - rien d'autre n'est réintroduit (le Message de souvenir n'a pas de rubrique).
 *
 * Aucun appel réseau, aucun envoi : la lecture d'une vidéo dans l'aperçu
 * repose sur les fichiers encore présents sur l'appareil, ou sur
 * l'hébergement existant de l'offre complète.
 */
export interface BuilderPreviewContent {
  content: MemorialContent;
  /** Rubriques montrées dans l'aperçu mais non publiées avec ce droit. */
  previewOnlySections: SectionId[];
}

export function builderPreviewContent(input: {
  draft: MemorialContent;
  projection: MemorialContent;
  accessLevel: unknown;
}): BuilderPreviewContent {
  if (input.accessLevel === "complet") return { content: input.projection, previewOnlySections: [] };
  const content = withPreparedGallery(input.draft, input.projection, input.accessLevel);
  if (readHiddenSections(input.draft).includes("video")) return { content, previewOnlySections: [] };
  const video = inspectVideoContent(input.draft);
  if (video.status !== "valid" || video.items.length === 0) return { content, previewOnlySections: [] };
  return {
    content: {
      ...content,
      video: { items: video.items.map((item) => ({ id: item.id, title: item.title, durationSeconds: item.durationSeconds })) },
    } as MemorialContent,
    previewOnlySections: ["video"],
  };
}

/**
 * Lot 10-A — la galerie préparée, entière, pour l'aperçu d'un hommage
 * gratuit de plus de six photographies. Pur : la projection reçue n'est
 * jamais modifiée (un nouvel objet est rendu, la galerie est une copie) ;
 * dans tous les autres cas, la projection elle-même est rendue.
 */
function withPreparedGallery(draft: MemorialContent, projection: MemorialContent, accessLevel: unknown): MemorialContent {
  if (accessLevel !== "avis") return projection;
  if (!Object.prototype.hasOwnProperty.call(projection, "gallery")) return projection;
  const prepared = inspectGallery(draft);
  if (prepared.status !== "valid" || prepared.gallery.items.length <= FREE_PUBLICATION_GALLERY_LIMIT) return projection;
  return { ...projection, gallery: structuredClone(prepared.gallery) as unknown as Record<string, unknown> };
}

/**
 * Marque, dans l'aperçu assemblé, les rubriques « aperçu seulement » : la
 * rubrique vidéo reçoit `requiresCompleteOffer`, qu'elle affiche en une
 * mention discrète, HORS du Master. Pur : renvoie une copie.
 */
export function markPreviewOnlySections(assembled: AssembledMemorial, previewOnlySections: readonly SectionId[]): AssembledMemorial {
  if (previewOnlySections.length === 0) return assembled;
  const mark = (section: AssembledSection): AssembledSection =>
    section.rendererKey === "VideoHommageV1Section" && previewOnlySections.includes(section.sectionId)
      ? { ...section, props: { ...section.props, requiresCompleteOffer: true } }
      : section;
  return { ...assembled, sections: assembled.sections.map(mark), archivedSections: assembled.archivedSections.map(mark) };
}
