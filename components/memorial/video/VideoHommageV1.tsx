"use client";

import { useId, useMemo, useState, type CSSProperties } from "react";
import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import type { VideoComposition, VideoGround } from "@/config/video-compositions";
import { SkinScope } from "@/components/memorial/SkinScope";
import { ebGaramond, ebGaramondItalic, epureMediumItalic, offeringsMediumSerif } from "@/components/builder/fonts";
import { videoDisplayTitle, type VideoHommageItem } from "@/lib/memorial/video/video-hommage";
import { VIDEO_HOMMAGE_TEXTS } from "./texts";
import {
  VIDEO_HOMMAGE_PRESENTATION_VARIANT,
  VIDEO_MASTER_SIZES,
  VIDEO_MASTERS,
  VIDEO_MASTERS_INSTALLED,
  videoMasterSrcSet,
  type VideoMasterLayout,
} from "./video-masters";
import { VIDEO_SCENE_SIZE } from "@/lib/memorial/video/video-capacity";
import { VideoHommageMore, type VideoHommageMoreSource } from "./VideoHommageMore";
import { VideoHommagePlayer } from "./VideoHommagePlayer";
import { VideoHommageSelectors } from "./VideoHommageSelectors";
import type { VideoDress } from "./video-dress";
import {
  VIDEO_EPURE_DESKTOP_BACKGROUND,
  VIDEO_EPURE_MOBILE_BACKGROUND,
  VIDEO_EPURE_MOBILE_SCENE_HEIGHT,
  VIDEO_EPURE_SPRIG,
  type EpureVideoImage,
} from "@/config/video-epure-tokens";
import { decorVars } from "@/lib/memorial/decor/decor-layers";
import styles from "./VideoHommageV1.module.css";

/** 13-L5 — `image-set` AVIF puis WebP d'une image Épure (fond posé par la feuille de style). */
const imageSet = (image: EpureVideoImage) => `image-set(url("${image.avif}") type("image/avif"), url("${image.webp}") type("image/webp"))`;

/** 13-L5 — hauteur du Master et fonds vierges Épure, transmis à la feuille de style en variables. */
const EPURE_BACKGROUNDS = {
  "--video-epure-scene-h": String(VIDEO_EPURE_MOBILE_SCENE_HEIGHT),
  "--video-paper-mobile": VIDEO_EPURE_MOBILE_BACKGROUND.paper,
  "--video-paper-desktop": VIDEO_EPURE_DESKTOP_BACKGROUND.paper,
  ...decorVars({
    "--video-epure-d-1280": imageSet(VIDEO_EPURE_DESKTOP_BACKGROUND.w1280),
    "--video-epure-d-1672": imageSet(VIDEO_EPURE_DESKTOP_BACKGROUND.w1672),
    "--video-epure-m768-haut": imageSet(VIDEO_EPURE_MOBILE_BACKGROUND.w768.haut),
    "--video-epure-m768-milieu": imageSet(VIDEO_EPURE_MOBILE_BACKGROUND.w768.milieu),
    "--video-epure-m768-bas": imageSet(VIDEO_EPURE_MOBILE_BACKGROUND.w768.bas),
    "--video-epure-m1024-haut": imageSet(VIDEO_EPURE_MOBILE_BACKGROUND.w1024.haut),
    "--video-epure-m1024-milieu": imageSet(VIDEO_EPURE_MOBILE_BACKGROUND.w1024.milieu),
    "--video-epure-m1024-bas": imageSet(VIDEO_EPURE_MOBILE_BACKGROUND.w1024.bas),
  }),
};

/** Les polices des Masters, posées par la rubrique elle-même (convention des rubriques V2). */
const SCENE_FONTS = [ebGaramond, ebGaramondItalic].map((font) => font.variable).join(" ");

/** 13-B.11 — graisses des maquettes culturelles (EB Garamond Medium), déjà chargées par les autres rubriques. */
const CULTURAL_FONTS = [epureMediumItalic, offeringsMediumSerif].map((font) => font.variable).join(" ");

/** 13-B.11 — encres et papiers d'une composition, transmis à la feuille de style en variables. */
const culturalVars = ({ ink, mobile, desktop }: VideoComposition): Record<string, string> => ({
  "--video-paper-mobile": mobile.tone,
  "--video-paper-desktop": desktop.tone,
  "--video-c-text": ink.text,
  "--video-c-line": ink.line,
  ...(ink.lineDesktop ? { "--video-c-line-desktop": ink.lineDesktop } : {}),
  "--video-c-rule": ink.rule,
  "--video-c-frame": ink.frame,
});

export interface VideoHommageV1Props {
  /**
   * Vidéos dans l'ordre choisi par la famille. Les trois premières forment la
   * présentation principale (scène du Master) ; les suivantes (aperçu) sont
   * proposées derrière « Voir plus de vidéos » (10-B3-D).
   */
  items: readonly VideoHommageItem[];
  /**
   * 10-B3-D — page publique : vidéos supplémentaires NON signées, demandées
   * au serveur seulement si le visiteur les demande. Absent : les vidéos
   * au-delà de la troisième dans `items` (aperçu).
   */
  more?: VideoHommageMoreSource;
  /**
   * Ambiance du mémorial. Depuis la décision PO « Master Light universel »
   * (VID-05B), elle ne change plus la présentation de la rubrique, toujours
   * en Light ; elle reste exposée en `data-memorial-variant`.
   */
  skinVariant: SkinVariant;
  language: Language;
  /** `page` : titre de niveau 1 (pilote) ; `section` : niveau 2 (mémorial). */
  headingLevel?: "page" | "section";
  /** VID-08 — renouvellement des adresses signées expirées, si l'hôte le permet. */
  onSourcesExpired?: () => void;
  /**
   * 13-L5 — habillage de la collection (contrat 13-C09 Vidéo Épure). Absent :
   * Master Intemporel, inchangé. `epure` : fonds vierges Épure, titre posé
   * par la rubrique (traduit, accessible), cadres et sélecteurs Épure. Même
   * lecteur, mêmes sélecteurs, mêmes règles : seul l'habillage change.
   */
  dress?: "epure";
  /**
   * 13-B.11 — composition culturelle : ses fonds, ses encres, la géométrie de
   * sa collection. Elle remplace l'habillage universel, jamais le moteur.
   */
  composition?: VideoComposition;
}

/**
 * VID-05A — la rubrique « Des instants pour se souvenir ».
 *
 * Présentation seulement : la rubrique reçoit des vidéos déjà décrites
 * (`VideoHommageItem`) et ne sait pas d'où elles viennent. La même rubrique
 * sert la démonstration locale du Builder (adresses `blob:`), la Preview et,
 * plus tard, la page publique (flux Mux fournis par le serveur). Elle
 * n'écrit rien, ne transfère rien et n'appelle aucun service.
 *
 * Composition (décision PO, scène unique par Master) :
 *  - Desktop (conteneur ≥ 1024 px) : lecteur à gauche, sélecteurs à droite ;
 *  - Mobile : lecteur en partie haute, sélecteurs en dessous ;
 *  - une seule vidéo : lecteur seul, sans sélecteur ;
 *  - deux ou trois vidéos : lecteur et sélecteurs ;
 *  - quatre vidéos ou plus (10-B3-D) : la scène garde les trois premières ;
 *    une action discrète « Voir plus de vidéos », SOUS la scène, ouvre les
 *    suivantes à la demande (`VideoHommageMore`). Les Masters, leurs
 *    proportions et la composition principale ne changent pas.
 *
 * La bascule Mobile / Desktop suit la largeur RÉELLE du conteneur (requête de
 * conteneur à 1024 px, comme les Offrandes) : l'image du Master non affiché
 * est en `display: none` et, chargée en différé, n'est pas téléchargée.
 *
 * Présentation (VID-05B, décision PO) : Master Light, textes et commandes
 * Light dans les deux ambiances du mémorial (`VIDEO_HOMMAGE_PRESENTATION_VARIANT`).
 */
export function VideoHommageV1({ items, more, skinVariant, language, headingLevel = "section", onSourcesExpired, dress: collectionDress, composition }: VideoHommageV1Props) {
  const texts = VIDEO_HOMMAGE_TEXTS[language];
  const shown = useMemo(() => items.slice(0, VIDEO_SCENE_SIZE), [items]);
  const known = useMemo(() => items.slice(VIDEO_SCENE_SIZE), [items]);
  const extra: VideoHommageMoreSource | null = more !== undefined ? (more.count > 0 ? more : null) : known.length > 0 ? { count: known.length, known } : null;
  const [selectedId, setSelectedId] = useState<string | null>(shown[0]?.id ?? null);
  const [playRequest, setPlayRequest] = useState(0);

  // La vidéo affichée disparaît (retrait, remplacement) : retour à la première.
  const selectedIndex = Math.max(
    0,
    shown.findIndex((item) => item.id === selectedId),
  );
  const current = shown[selectedIndex] ?? null;
  const headingId = useId();

  const select = (index: number) => {
    const target = shown[index];
    if (target === undefined) return;
    setSelectedId(target.id);
    // Action explicite du visiteur : la vidéo choisie démarre (décision PO).
    setPlayRequest((value) => value + 1);
  };

  const Heading = headingLevel === "page" ? "h1" : "h2";
  const currentTitle = current === null ? null : videoDisplayTitle(current, selectedIndex, texts.defaultTitle);
  // Master Light universel : la présentation ne suit pas l'ambiance du mémorial.
  // Une composition culturelle porte sa propre ambiance (Intemporel Dark, Épure Light).
  const presentation = composition?.variant ?? VIDEO_HOMMAGE_PRESENTATION_VARIANT;
  const dress: VideoDress | undefined = composition ? "cultural" : collectionDress;
  const epure = dress === "epure";
  const paperVars: Record<string, string> = composition
    ? culturalVars(composition)
    : epure
    ? EPURE_BACKGROUNDS
    : {
        "--video-paper-mobile": VIDEO_MASTERS.mobile[presentation].paper,
        "--video-paper-desktop": VIDEO_MASTERS.desktop[presentation].paper,
      };
  const paper = paperVars as CSSProperties;

  return (
    <SkinScope skin={composition?.collection ?? (epure ? "epure" : "intemporel")} skinVariant={presentation}>
      <section
        className={`${styles.root} ${SCENE_FONTS}${composition ? ` ${CULTURAL_FONTS}` : ""}`}
        aria-labelledby={headingId}
        style={extra === null && !composition ? undefined : paper}
        data-video-hommage=""
        data-dress={dress}
        data-collection={composition?.collection}
        data-composition={composition?.id}
        data-variant={presentation}
        data-memorial-variant={skinVariant}
        data-count={shown.length}
        data-total={shown.length + (extra?.count ?? 0)}
        data-masters={VIDEO_MASTERS_INSTALLED ? "installed" : "absent"}
      >
        <div className={styles.scene} style={paper}>
          {composition && (
            <>
              <CulturalGround layout="mobile" ground={composition.mobile} />
              <CulturalGround layout="desktop" ground={composition.desktop} />
            </>
          )}
          {dress === undefined && VIDEO_MASTERS_INSTALLED && (
            <>
              <MasterPicture layout="mobile" skinVariant={presentation} />
              <MasterPicture layout="desktop" skinVariant={presentation} />
            </>
          )}
          <div className={styles.content}>
            <header className={styles.heading}>
              <Heading id={headingId} className={styles.title}>
                {texts.title}
              </Heading>
              {epure && (
                <span className={styles.epureDivider} aria-hidden="true">
                  <span />
                  {/* eslint-disable-next-line @next/next/no-img-element -- ornement du paquet, taille native */}
                  <img src={VIDEO_EPURE_SPRIG.src} width={VIDEO_EPURE_SPRIG.width} height={VIDEO_EPURE_SPRIG.height} alt="" draggable={false} />
                  <span />
                </span>
              )}
              <p className={styles.subtitle}>{texts.subtitle}</p>
            </header>
            <div className={styles.stage} data-layout={shown.length > 1 ? "with-selectors" : "player-only"}>
              <div className={styles.playerSlot}>
                <VideoHommagePlayer item={current} title={currentTitle} texts={texts} playRequest={playRequest} onExpired={onSourcesExpired} />
              </div>
              {shown.length > 1 && (
                <div className={styles.selectorsSlot}>
                  <VideoHommageSelectors items={shown} selectedIndex={selectedIndex} texts={texts} onSelect={select} dress={dress} />
                </div>
              )}
            </div>
          </div>
        </div>
        {extra !== null && <VideoHommageMore source={extra} texts={texts} onSourcesExpired={onSourcesExpired} dress={dress} />}
      </section>
    </SkinScope>
  );
}

/**
 * 13-B.11 — le fond d'une composition culturelle : ornements seulement, ni
 * texte, ni image de vidéo. Mêmes règles que les Masters : AVIF puis WebP, et
 * le format non affiché n'est jamais demandé au réseau.
 */
function CulturalGround({ layout, ground }: { layout: VideoMasterLayout; ground: VideoGround }) {
  return (
    <picture className={layout === "mobile" ? styles.masterMobile : styles.masterDesktop}>
      <source type="image/avif" srcSet={ground.avif} />
      <img src={ground.webp} alt="" width={ground.width} height={ground.height} className={styles.masterImage} loading="lazy" decoding="async" draggable={false} data-video-ground={layout} />
    </picture>
  );
}

/**
 * Un Master : AVIF (principal) puis WebP sans perte (repli), chacun à deux
 * largeurs. Seule la variante (Light ou Dark) du mémorial est rendue ; le
 * format non affiché (Mobile ou Desktop) est en `display: none` et, chargé en
 * différé, n'est jamais demandé au réseau.
 */
function MasterPicture({ layout, skinVariant }: { layout: VideoMasterLayout; skinVariant: SkinVariant }) {
  const master = VIDEO_MASTERS[layout][skinVariant];
  const fallback = master.webp[master.webp.length - 1]!;
  return (
    <picture className={layout === "mobile" ? styles.masterMobile : styles.masterDesktop}>
      <source type="image/avif" srcSet={videoMasterSrcSet(master.avif)} sizes={VIDEO_MASTER_SIZES} />
      <img
        src={fallback.src}
        srcSet={videoMasterSrcSet(master.webp)}
        sizes={VIDEO_MASTER_SIZES}
        alt=""
        width={master.width}
        height={master.height}
        className={styles.masterImage}
        loading="lazy"
        decoding="async"
        draggable={false}
        data-video-master={`${layout}-${skinVariant}`}
      />
    </picture>
  );
}
