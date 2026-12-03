/**
 * 10-B3-C — capacité vidéo de l'offre complète : MIROIR figé des réglages
 * `memorial_access_settings` (supabase/migrations/20261205090000_chef10_b3cd_video_settings.sql),
 * seule source de vérité. Le serveur (réservation, acceptation finale sur la
 * durée MESURÉE par Mux, garde du brouillon HD417) décide toujours ; ces
 * valeurs servent au Builder, à l'aperçu, à l'offre et aux messages, et à un
 * premier refus côté serveur de la taille DÉCLARÉE d'un fichier.
 *
 * `video-capacity.test.ts` vérifie qu'elles sont égales aux valeurs par
 * défaut de la migration : une divergence casse la suite, jamais la promesse
 * faite à la famille. Aucune interface d'administration ne les modifie à ce
 * stade (propagation au Builder et à l'offre non encore validée).
 */
export const VIDEO_CAPACITY = Object.freeze({
  /** `complete_video_slots` — vidéos de l'offre complète. */
  slots: 6,
  /** `complete_video_total_ms` — durée cumulée, en millisecondes. */
  totalMs: 1_200_000,
  /** `video_physical_rows_cap` — garde-fou physique (expérimental), serveur seul. */
  physicalResources: 18,
  /**
   * `video_file_max_bytes` — 2 Go DÉCIMAUX (2 000 000 000 octets), sous
   * réserve de recette. Contrôle d'une taille DÉCLARÉE (navigateur, puis
   * serveur) : Mux n'offre aucun plafond d'envoi et ne restitue pas la taille
   * reçue ; ce n'est donc pas une borne physique inviolable.
   */
  fileMaxBytes: 2_000_000_000,
});

/**
 * Plafond STRUCTUREL d'une liste de vidéos du brouillon (borne haute de la
 * contrainte `complete_video_slots between 1 and 20`). Au-delà seulement, la
 * liste est illisible ; entre la capacité commerciale et ce plafond (réglage
 * abaissé plus tard), elle reste lisible, publiable et réductible.
 */
export const VIDEO_DRAFT_STRUCTURAL_MAX = 20;

/**
 * 10-B3-C+D-R1 — `video_upload_timeout_seconds` : délai demandé à Mux pour une
 * NOUVELLE adresse d'envoi direct (6 h, décision PO ; Mux accepte 60 à
 * 604 800 s). `upload_expires_at` reste la durée RENVOYÉE par Mux ; une
 * adresse déjà délivrée n'est jamais prolongée. Distinct du bail technique de
 * réconciliation (`p_claim_seconds`, au plus 3 600 s).
 */
export const VIDEO_UPLOAD_TIMEOUT_SECONDS = 21_600;

/** Taille déclarée admissible (octets entiers, positifs, au plus 2 Go décimaux). */
export function isVideoFileSizeAdmissible(bytes: number): boolean {
  return Number.isSafeInteger(bytes) && bytes > 0 && bytes <= VIDEO_CAPACITY.fileMaxBytes;
}

/**
 * 10-B3-D — vidéos de la PRÉSENTATION PRINCIPALE (scène du Master, décision
 * PO : les quatre Masters sont protégés). Au-delà, les vidéos suivantes sont
 * proposées derrière « Voir plus de vidéos », signées seulement à la demande.
 */
export const VIDEO_SCENE_SIZE = 3;
