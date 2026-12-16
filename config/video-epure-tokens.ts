/**
 * 13-L5 — « Des instants pour se souvenir », habillage Épure (paquet
 * 13-C09 HERITAGE_EPURE_VIDEO_V1_0, contrat CONTRAT_VIDEO_EPURE_V1_0).
 *
 * MATIÈRE SEULEMENT : le moteur de la rubrique (lecteur, lecture Mux,
 * jetons signés, règles commerciales, limites, « Voir plus de vidéos »)
 * reste celui de `components/memorial/video/`. Ce fichier ne donne que les
 * fonds vierges du Studio, le rameau du titre et la géométrie mesurée sur
 * les Masters (pixels source, convertis en unités de conteneur par la
 * feuille de style).
 *
 * Fichiers servis : `public/assets/video-hommage/epure/v1/<sha256>-<nom>`,
 * copiés octet pour octet depuis le paquet (empreinte revérifiée par
 * `config/epure-assets.test.ts`).
 */

const DIR = "/assets/video-hommage/epure/v1";

const file = (sha256: string, name: string) => `${DIR}/${sha256}-${name}`;

/** Une image en deux formats : AVIF (principal) et WebP (repli). */
export interface EpureVideoImage {
  avif: string;
  webp: string;
}

/** Fonds vierges Desktop (1672 × 941) : 1280w et 1672w. */
export const VIDEO_EPURE_DESKTOP_BACKGROUND = {
  width: 1672,
  height: 941,
  paper: "#022C37",
  w1280: {
    avif: file("c079e5b6d16c53f5e7fb30cf261655a06b95a0a1b4c8c06fe4ef70dbc9f6046e", "epure-video-desktop-1280w.avif"),
    webp: file("9d6420f70f83dcb29e579ef030154c7c945cee529f96a2527eb92772ac557fd2", "epure-video-desktop-1280w.webp"),
  },
  w1672: {
    avif: file("e3d9b027f675f0ba79282f8762f746f368cbafc0d87225f0ddd90f628e02214e", "epure-video-desktop-1672w.avif"),
    webp: file("b40cd51c1cfc8bc5d02303e83e584890f20a924a6afb2b5d6401aa83bf4354f6", "epure-video-desktop-1672w.webp"),
  },
} as const;

/**
 * Fond Mobile en trois pièces (largeur source 1024) : haut 880, milieu
 * 240 (périodique, répété verticalement) et bas 400. La scène Mobile a
 * une hauteur variable selon le nombre de vidéos de la scène.
 */
export const VIDEO_EPURE_MOBILE_BACKGROUND = {
  width: 1024,
  paper: "#092B35",
  heights: { haut: 880, milieu: 240, bas: 400 },
  w768: {
    haut: {
      avif: file("5223187e4369c82c715ee02641c20c906d4b84d5be192318541989ee8080dc5c", "epure-video-mobile-haut-768w.avif"),
      webp: file("c7cbbee7ab4bcb78da66e6636a1f67c8be4c896af7d635e4d24de3224c0da298", "epure-video-mobile-haut-768w.webp"),
    },
    milieu: {
      avif: file("d19d1c5129158fa7f97f2adfb164f09e462469bcbb7ab102766b67c50b5ccf11", "epure-video-mobile-milieu-768w.avif"),
      webp: file("d1394ee81e67441e296a5ad4929f05cb3c7dde273b417d049fcd1f435b12d0fc", "epure-video-mobile-milieu-768w.webp"),
    },
    bas: {
      avif: file("a08c490450b2c66eac590010d19f4f539c8822ce6f704db625e98efa6cf5a80e", "epure-video-mobile-bas-768w.avif"),
      webp: file("83ac9a319acbd0a1f130271f6bd3aa16de86647f7971443f0f0ec250557b8f00", "epure-video-mobile-bas-768w.webp"),
    },
  },
  w1024: {
    haut: {
      avif: file("16b1b32e37ea55fd410fe7aeaf72b8c56784f9491021e1843cb90b126f3ecdcd", "epure-video-mobile-haut-1024w.avif"),
      webp: file("8be4eae91a69a7f96991d102c04bd47735d44773fd6654e10a737d3a0078ee31", "epure-video-mobile-haut-1024w.webp"),
    },
    milieu: {
      avif: file("b912f223c637565fcdb7cfa191cbd1a2ac8df5e1b3473cfd7bc44296c2e5808b", "epure-video-mobile-milieu-1024w.avif"),
      webp: file("a57b1e1e980e3b4748225598ffdddc3bff5877b73d1d168e26b73ac046ab7f50", "epure-video-mobile-milieu-1024w.webp"),
    },
    bas: {
      avif: file("1fce5912c12ec351a8a324ea1a013d9bcaefd5794f10b1e4c92914833089f282", "epure-video-mobile-bas-1024w.avif"),
      webp: file("3dc242eefb78cb5d1b09047e3eab5394ca02685fb9dbdb7490b0b0c02dc85cb4", "epure-video-mobile-bas-1024w.webp"),
    },
  },
} as const;

/** Rameau du filet sous le titre (80 × 56, extrait du Master Desktop). */
export const VIDEO_EPURE_SPRIG = {
  src: file("697dbbe73b162443149491d71cc0ebf381a8dd863589284c29e4c759969433b3", "epure-video-rameau-titre.webp"),
  width: 80,
  height: 56,
} as const;

/**
 * Hauteur source de la scène Mobile selon le nombre de vidéos de la scène
 * (contrat § 3) : 1 → 1240, 2 → 1392, 3 → 1536.
 */
export const VIDEO_EPURE_MOBILE_SCENE_HEIGHT: Readonly<Record<1 | 2 | 3, number>> = { 1: 1240, 2: 1392, 3: 1536 };

/** Hauteur source de la scène Mobile pour `count` vidéos dans la scène. */
export function videoEpureMobileSceneHeight(count: number): number {
  const n = Math.min(3, Math.max(1, Math.round(count))) as 1 | 2 | 3;
  return VIDEO_EPURE_MOBILE_SCENE_HEIGHT[n];
}

/**
 * Tailles de texte (pixels source), ajustées par le paquet sur les
 * largeurs mesurées au Master (`render_video.py`, `sizes()`).
 */
export const VIDEO_EPURE_TYPE = {
  desktop: { title: 86.4, subtitle: 41.4, item: 34.9, duration: 26 },
  mobile: { title: 95.1, subtitle: 41.6, item: 43.1, duration: 31 },
} as const;
