"use client";

import { useRouter } from "next/navigation";
import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import type { VideoComposition } from "@/config/video-compositions";
import type { VideoDraftItem } from "@/lib/memorial/video/video-content";
import { publicVideoItems, type PublicVideoDeferredMap, type PublicVideoPlaybackMap } from "@/lib/memorial/video/video-section";
import { usePublicVideoMore, type PublicVideoMoreLoader } from "./public-video-more";
import type { VideoHommageMoreSource } from "./VideoHommageMore";
import { VideoHommageV1 } from "./VideoHommageV1";
import { useVideoPreviewHost } from "./video-preview-host";
import { VIDEO_HOMMAGE_TEXTS } from "./texts";
import styles from "./VideoHommageV1Section.module.css";

export interface VideoHommageV1SectionProps {
  skinVariant: SkinVariant;
  language: Language;
  /** Les vidéos décrites dans le contenu assemblé (copie publiée ou projection de l'aperçu), dans leur ordre. */
  items: readonly VideoDraftItem[];
  /**
   * Page publique seulement : les lectures signées par le serveur pour cette
   * visite, par identifiant de vidéo. Absent : la rubrique demande à l'hôte
   * de l'aperçu ; sans hôte, elle ne dessine rien.
   */
  publicPlayback?: PublicVideoPlaybackMap;
  /**
   * 10-B3-D — page publique : les vidéos publiées au-delà de la présentation
   * principale, SANS adresse (ni flux ni vignette). Signées seulement si le
   * visiteur les demande (« Voir plus de vidéos »), après une nouvelle
   * vérification serveur.
   */
  publicDeferred?: PublicVideoDeferredMap;
  /**
   * VID-15 — aperçu du Builder d'un hommage en offre gratuite : la rubrique
   * est montrée pour être découverte, mais ne sera publiée qu'avec l'hommage
   * complet. Une mention discrète le dit, HORS du Master. Jamais posé sur la
   * page publique.
   */
  requiresCompleteOffer?: boolean;
  /** 13-L5 — habillage de la collection : absent = Intemporel (inchangé), `epure` = habillage Épure, même moteur. */
  collection?: "epure";
  /** 13-B.11 — composition culturelle de l'identité artistique publiée : absente = rubrique universelle. */
  composition?: VideoComposition;
}

/**
 * VID-08 — la rubrique vidéo dans le mémorial assemblé (aperçu et page
 * publique). Elle réutilise telle quelle la rubrique VID-05A/05B
 * (`VideoHommageV1`, Master Light universel) : aucune nouvelle direction
 * artistique. Rien à lire réellement : rien n'est dessiné (jamais de lecteur
 * vide ni de fausse vidéo publiée).
 */
export function VideoHommageV1Section({ skinVariant, language, items, publicPlayback, publicDeferred, requiresCompleteOffer = false, collection, composition }: VideoHommageV1SectionProps) {
  const host = useVideoPreviewHost();
  const router = useRouter();
  const loadMore = usePublicVideoMore();

  if (publicPlayback !== undefined) {
    const shown = publicVideoItems(items, publicPlayback);
    if (shown.length === 0) return null;
    // Jetons expirés (visite longue) : la page publique, jamais mise en cache, signe de nouvelles adresses.
    const more = publicMore(items, publicDeferred, loadMore);
    return <VideoHommageV1 items={shown} more={more} skinVariant={skinVariant} language={language} dress={collection} composition={composition} onSourcesExpired={() => router.refresh()} />;
  }

  if (host === null) return null;
  const shown = host.resolve(items);
  if (shown.length === 0) return null;
  const rubrique = <VideoHommageV1 items={shown} skinVariant={skinVariant} language={language} dress={collection} composition={composition} onSourcesExpired={host.reload} />;
  if (!requiresCompleteOffer) return rubrique;
  return (
    <>
      <p className={styles.previewOnlyNote} data-video-preview-only="">
        {VIDEO_HOMMAGE_TEXTS[language].requiresComplete}
      </p>
      {rubrique}
    </>
  );
}

/**
 * 10-B3-D — les vidéos supplémentaires de la page publique : annoncées par
 * leur nombre, signées seulement à la demande du visiteur. Une vidéo que le
 * serveur ne signe plus (droits fermés, version retirée, échéance) est
 * simplement absente ; aucune : « indisponible ».
 */
function publicMore(items: readonly VideoDraftItem[], deferred: PublicVideoDeferredMap | undefined, load: PublicVideoMoreLoader | null): VideoHommageMoreSource | undefined {
  if (deferred === undefined || load === null) return undefined;
  const wanted = items.filter((item) => Object.prototype.hasOwnProperty.call(deferred, item.id));
  if (wanted.length === 0) return undefined;
  return {
    count: wanted.length,
    load: async () => publicVideoItems(wanted, await load(wanted.map((item) => item.id))),
  };
}
