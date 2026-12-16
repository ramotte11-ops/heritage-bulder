/**
 * 13-L5 — Galerie de souvenirs, Album complet et Visionneuse, collection
 * ÉPURE : la MATIÈRE du moteur A13 (contrat 13-C08
 * `CONTRAT_GALERIE_ALBUM_EPURE_V1_0`, jetons `TOKENS_GALERIE_EPURE_V1_0.json`).
 *
 * Même moteur, même géométrie, même solveur, mêmes décisions média : la
 * Galerie Épure est la Galerie Light V2.1 (« geometryDivergenceWithIntemporelLight:
 * NONE ») habillée d'autres fonds, papiers et encres. Rien ici n'est lu par
 * le solveur, les manifestes, la mise en page, l'arbitrage des légendes ou
 * l'autorité des glyphes du titre : seuls les composants de rendu le lisent,
 * sous `A13CollectionProvider` (voir `components/memorial/gallery/a13-collection.tsx`).
 *
 * Règle d'affichage inchangée (moteur A13) : 0–1 photo → pas de Galerie,
 * 2…6 → G2…G6 (six photos visibles au plus), 7+ → Signature et CTA
 * « Voir plus » (texte i18n A13).
 */

const V1 = "/assets/gallery/epure/v1";

export const GALLERY_EPURE_FILES = {
  backgroundDesktop: `${V1}/fonds/94c380419d1c12c2b5d4d7e944a703f2e26c07031d0bc275fa0df3051a085ca6-epure-galerie-desktop-background-common.webp`,
  backgroundMobile: `${V1}/fonds/f0a231e453bde5dada2153f820f1ff910c3d70d475071ce6e0a35efc9b116f91-epure-galerie-mobile-background-common.webp`,
  titleSprig: `${V1}/ornements/445feaf6151a1c374b8e115036bb87044c39cd591b8178465ee5f1c93de64e99-epure-galerie-rameau-titre.webp`,
  albumDesktopTop: `${V1}/album/a302918e025c6749eea1eb4eb8a74e3c66cf56b2ae7c627f0ec931cd9de831ad-epure-album-desktop-top.webp`,
  albumDesktopBody: `${V1}/album/12aeae2c923de2c25262e1345fa56f6783aeb636e7ee3464ebb5af9adf17002e-epure-album-desktop-body.webp`,
  albumMobileTop: `${V1}/album/e4e276c50009cbb2f3dd627310d064eb078612f34383f95773ff07d96aac9699-epure-album-mobile-top.webp`,
  albumMobileBody: `${V1}/album/581b64d2b498837970e463e70f0df630144974b1d7a69057e7aaa47d2b0ba8a9-epure-album-mobile-body.webp`,
  viewerEnvironment: `${V1}/visionneuse/5ce73d17a3ba4dc76571935b602b8b85a6f5fef55b8b3b8ed86359bccdfa58d6-epure-viewer-environment-tile.webp`,
  viewerPaper: `${V1}/visionneuse/a0deb8bd985f33df9c9c2a2a8ff083ce356e2d8926659041a0be8279547f9672-epure-viewer-print-paper-tile.webp`,
} as const;

/** Fonds communs à tous les états (mêmes canevas que Light : 1670 × 941, 941 × 1672). */
export const GALLERY_EPURE_BACKGROUNDS = {
  desktop: { src: GALLERY_EPURE_FILES.backgroundDesktop, width: 1670, height: 941 },
  mobile: { src: GALLERY_EPURE_FILES.backgroundMobile, width: 941, height: 1672 },
} as const;

/** Séparateur Mobile du bloc titre : même dessin A13, rameau et filets Épure. */
export const GALLERY_EPURE_MOBILE_SEPARATOR_ART = {
  sprigSrc: GALLERY_EPURE_FILES.titleSprig,
  sprigFile: { width: 113, height: 63 },
  sprigViewBox: { x: 0, y: 0, width: 113, height: 63 },
  ruleColor: "rgba(7,52,64,0.80)",
} as const;

/** Continuation basse Mobile (médiane de la bande centrale du fond, 60 dernières rangées). */
export const GALLERY_EPURE_MOBILE_BOTTOM_CONTINUATION = {
  baseColor: "#FCFAFB",
  baseColorRgb: [252, 250, 251],
  textureOpacity: 0.18,
  seamBlendCss: 20,
} as const;

/** Album complet : TOP / BODY Desktop (1670 × 941) et Mobile (1024 × 1536), mêmes fondus. */
export const GALLERY_EPURE_ALBUM = {
  desktop: {
    top: { src: GALLERY_EPURE_FILES.albumDesktopTop, width: 1670, height: 941 },
    body: { src: GALLERY_EPURE_FILES.albumDesktopBody, width: 1670, height: 941 },
  },
  mobile: {
    top: { src: GALLERY_EPURE_FILES.albumMobileTop, width: 1024, height: 1536 },
    body: { src: GALLERY_EPURE_FILES.albumMobileBody, width: 1024, height: 1536 },
  },
  underlay: "#FCFAFB",
} as const;

/** Visionneuse : tuiles périodiques et encres (le masque de bord 9-slice V2 reste commun). */
export const GALLERY_EPURE_VIEWER = {
  assets: {
    environment: { src: GALLERY_EPURE_FILES.viewerEnvironment, size: 1024, targetToken: "#FBFAFB" },
    paper: { src: GALLERY_EPURE_FILES.viewerPaper, size: 1024 },
  },
  material: {
    environment: "#FBFAFB",
    paperBase: "#FBFAF7",
    paperHighlight: "#FFFFFF",
    paperLowlight: "#E9E7E3",
    captionInk: "#242326",
    closeInk: "#073440",
    shadowContact: "0 2px 3px rgba(20,26,30,.22)",
    shadowMain: "0 18px 34px rgba(20,26,30,.14)",
  },
} as const;

/** Matière des tirages et du texte (CSS `[data-a13-collection="epure"]`), pour mémoire et tests. */
export const GALLERY_EPURE_MATERIAL = {
  titleInk: "#073440",
  microcopyInk: "#073440",
  captionInk: "#242326",
  paper: { base: "#F8F7F5", highlight: "#FFFFFF", lowlight: "#E8E6E3" },
  cta: {
    rest: { background: "#023545", text: "#FBFAF7" },
    hover: { background: "#0B4656", text: "#FFFFFF" },
    active: { background: "#012630", text: "#FFFFFF" },
    disabled: { background: "rgba(2,53,69,0.30)", text: "rgba(251,250,247,0.75)" },
    borderRadius: "9999px",
  },
  focus: "#D3583B",
} as const;

export const GALLERY_EPURE_ASSETS = [GALLERY_EPURE_FILES] as const;
