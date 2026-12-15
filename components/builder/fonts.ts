import { Cormorant_Garamond, EB_Garamond, Inter, La_Belle_Aurore, Playfair_Display } from "next/font/google";

/**
 * Mission 023 — the two typefaces the Studio's T01 design specifies
 * ("05 — MINI FICHE UI T01"): Playfair Display (serif) for the
 * HERITAGE logo and the screen's own title, Inter (sans-serif) for
 * every secondary/body/control text.
 *
 * `next/font/google` self-hosts both at build time (no runtime request
 * to Google Fonts from a visitor's browser, no layout shift) — this is
 * the standard, already-idiomatic way to load a Google font in this
 * Next.js version; see the framework's own font docs.
 *
 * Deliberately NOT wired into the root layout
 * (`app/layout.tsx`, shared by every route including `/login`,
 * `/admin`, `/activate`, `/owner`): T01 is the first screen this
 * mission actually designs, and nothing in the brief asks for a global
 * typography change across routes this mission does not touch. Each
 * font's `.variable` is applied locally, inside
 * `components/builder/LanguageStep.module.css`'s own scope, via the
 * CSS custom property it exposes — everything outside that component
 * keeps its existing font stack unchanged.
 */
export const playfairDisplay = Playfair_Display({
  subsets: ["latin"],
  weight: ["500", "600"],
  variable: "--font-heritage-serif",
  display: "swap",
});

export const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-heritage-sans",
  display: "swap",
});

/**
 * Mission 035 — the two typefaces the Hero Intemporel handoff's own
 * `hero-master-tokens.json` specifies (`typography.displayedName`/
 * `contextLabel`/`dates`: Cormorant Garamond 500; `typography.shortPhrase`:
 * La Belle Aurore 400) and that no earlier mission had integrated yet.
 * Section 13's own rule: "si les fontes exactes ne sont pas déjà
 * intégrées, les intégrer proprement via le système Next existant" —
 * this is that integration, via the exact same `next/font/google`
 * mechanism `playfairDisplay`/`inter` above already use, never a
 * substituted look-alike. Scoped locally to `HeroIntemporel.module.css`
 * via each font's own `.variable`, exactly like every other font in
 * this file — nothing outside the Hero renderer's own scope changes.
 */
export const cormorantGaramond = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["500"],
  variable: "--font-heritage-hero-serif",
  display: "swap",
});

export const laBelleAurore = La_Belle_Aurore({
  subsets: ["latin"],
  weight: ["400"],
  variable: "--font-heritage-hero-script",
  display: "swap",
});

/**
 * Mission 040B — the Ceremony Intemporel renderer's own typeface,
 * `spec/runtime-tokens.json`'s `fontFamily.display`/`fontFamily.body`:
 * "EB Garamond" (400). Integrated the same way every other Studio-named
 * typeface in this file is — `next/font/google`, self-hosted, scoped
 * locally via its own `.variable` (here, `CeremonyIntemporel.module.css`
 * alone) rather than wired into the root layout.
 *
 * `runtime-tokens.json` also names "EB Garamond SC" for the `label` role
 * (the small-caps zone headings — "DATE ET HEURE", "LIEU DE LA
 * CÉRÉMONIE", "INFORMATIONS PRATIQUES"). Google Fonts, and therefore
 * `next/font/google`, does not publish a distinct "EB Garamond SC"
 * family (verified against this project's own bundled
 * `next/dist/compiled/@next/font/dist/google/font-data.json`, which
 * lists "EB Garamond" but no "SC" sibling) — there is no real font file
 * to fetch or package, and this mission's own brief forbids packaging
 * font files directly into the Studio ZIP's place. Per the brief's own
 * "réutiliser les fonts déjà présentes... si elles correspondent aux
 * tokens Studio" latitude, the label role reuses this SAME `EB_Garamond`
 * family with `font-variant-caps: small-caps` (a standard CSS
 * substitution for a small-caps face when the true SC cut is
 * unavailable) — never a visually unrelated substitute typeface.
 */
export const ebGaramond = EB_Garamond({
  subsets: ["latin"],
  weight: ["400"],
  variable: "--font-heritage-ceremony-serif",
  display: "swap",
});

/**
 * Récit de vie Runtime V1.3.1 — the typography lock's own microcopy role
 * ("Des souvenirs qui restent.") requires EB Garamond ITALIC 400, which
 * `ebGaramond` above does not load (its `weight: ["400"]` call has no
 * `style` option, so `next/font/google` only fetches the upright cut).
 * Google Fonts does publish an EB Garamond italic 400 face — verified
 * against this project's own bundled
 * `next/dist/compiled/@next/font/dist/google/font-data.json`, whose
 * `"EB Garamond"` entry lists `"styles": ["normal", "italic"]` — so this
 * is a second, real font-loading call for the SAME family, never a
 * CSS `font-style: italic` synthetic slant applied to the upright face
 * (V1.3.1 contract: "Aucune autre police ni substitution n'est
 * autorisée"). Kept as its own export, its own `.variable`, rather than
 * widening `ebGaramond` itself to `style: ["normal", "italic"]`: every
 * existing caller of `ebGaramond` (CeremonyIntemporel today) keeps
 * loading exactly the one upright face it already depends on, unchanged.
 */
export const ebGaramondItalic = EB_Garamond({
  subsets: ["latin"],
  weight: ["400"],
  style: ["italic"],
  variable: "--font-heritage-recit-serif-italic",
  display: "swap",
});

/**
 * Avis de décès V2 (phase 1, pilote) — le nom du défunt. La maquette
 * Mobile Light le compose dans un Garamond gras ; ce n'est pas une
 * nouvelle famille : c'est une graisse supplémentaire d'une famille déjà
 * chargée ici, retenue par superposition avec la maquette (voir le
 * rapport de phase 1). Export distinct, comme `ebGaramondItalic`, pour
 * que les appelants existants gardent exactement les fichiers qu'ils
 * chargent aujourd'hui.
 */
export const avisNameSerif = EB_Garamond({
  subsets: ["latin"],
  weight: ["600"],
  variable: "--font-heritage-avis-name",
  display: "swap",
});

/**
 * Offrandes symboliques V1 (pilote M1) — le logo, « Un geste » et le bouton
 * des maquettes validées sont composés en EB Garamond 500. Graisse
 * supplémentaire d'une famille déjà chargée, en export distinct comme
 * `avisNameSerif` : les appelants existants ne chargent rien de plus.
 */
export const offeringsMediumSerif = EB_Garamond({
  subsets: ["latin"],
  weight: ["500"],
  variable: "--font-heritage-offerings-medium",
  display: "swap",
});

/**
 * 13-L5-B — Offrandes, habit Épure : les descriptions des cartes du Master
 * Épure sont composées en EB Garamond Medium Italic (contrat 13-C09 §3).
 * Graisse/style supplémentaires d'une famille déjà chargée, en export
 * distinct : les appelants existants ne chargent rien de plus.
 */
export const epureMediumItalic = EB_Garamond({
  subsets: ["latin"],
  weight: ["500"],
  style: ["italic"],
  variable: "--font-heritage-epure-medium-italic",
  display: "swap",
});
