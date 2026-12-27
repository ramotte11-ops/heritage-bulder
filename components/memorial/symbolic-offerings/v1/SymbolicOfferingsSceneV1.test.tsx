// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { UniversalOfferingKind } from "@/config/symbolic-offerings-v1-tokens";

/**
 * Offrandes symboliques V1 — pilote statique M1 (scène de recueillement).
 * Contrats : sources artistiques intactes (SHA-256 des livraisons PO),
 * versions servies présentes, une seule offrande par scène, textes validés
 * en texte vivant, aucun état « cartes », aucun branchement au registre des
 * rubriques. jsdom ne fait aucune mise en page : composition, lisibilité et
 * raccord flamme / mèche sont vérifiés par les planches de
 * `docs/validation/offrandes-v1/`.
 */

vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
}));

const { SymbolicOfferingsSceneV1 } = await import("./SymbolicOfferingsSceneV1");
const { OFFERINGS_V1_TOKENS, UNIVERSAL_OFFERING_KINDS } = await import("@/config/symbolic-offerings-v1-tokens");
const { RENDERER_KEYS, SECTION_RENDERERS } = await import("@/config/memorial-section-renderers");
const { EDITORIAL_CONTEXT_SECTIONS } = await import("@/config/sections");
const { RESERVED_MEMORIAL_SLOTS } = await import("@/config/memorial-section-order");
const { OFFERINGS_V1_TEXTS } = await import("./texts");

afterEach(cleanup);

const ROOT = path.resolve(import.meta.dirname, "../../../..");

/** SHA-256 des livraisons PO (`OFFRANDES_INTEMPOREL_RECUEILLEMENT_4_FONDS_V1.zip`,
 * `HERITAGE_OFFRANDES_OBJETS_ISOLES_V1.zip`). */
const PO_SOURCES: Record<string, string> = {
  "offrandes-recueillement-mobile-light.png": "3e34472567f5d81ea3ff9d5f1e4ff8fb667ebb6a3894e1c27bc1aee4f4781f58",
  "offrandes-recueillement-mobile-dark.png": "fc57a1982ae473aa3d843ae578bae939093c6110d8350b64f327be35b8df2381",
  "offrandes-recueillement-desktop-light.png": "f491b13184b7d17861b15a4adb58275749c3386206c9174789dcd20c7b55d68e",
  "offrandes-recueillement-desktop-dark.png": "2204e3aa6163af9049d9a80dbb0dac8936e8e9ca93331368365019d5b9e6a2e2",
  "01_Bougie_eteinte.png": "4f3df62e630de0fb53e2e360a6493c608bed0f2520d83599ecba79800a383a98",
  "02_Flamme.png": "e8a4ba480135201d733debd6355d4f618114c6d33b44bddac5158197c6235a9b",
  "03_Lys_ivoire.png": "71d74bb473a6eb77e8eb43869985af63f3f0eb457fb9878e57f71b95ca038b7e",
  "04_Coeur_sculpte.png": "0e072f5f25c30832a0ac2ac4d3701edbf865e8bbddab886484579f1a7a5c1364",
};

const CONFIRMATIONS = {
  bougie: "Une lumière brille désormais en sa mémoire.",
  lys: "Une fleur déposée en sa mémoire.",
  coeur: "Une pensée d’amour offerte en sa mémoire.",
} as const;

const COMPOSITIONS = (["light", "dark"] as const).flatMap((variant) =>
  (["mobile", "desktop"] as const).map((layout) => [`${layout} ${variant}`, OFFERINGS_V1_TOKENS[variant][layout]] as const),
);

describe("Offrandes V1 — assets", () => {
  it.each(Object.entries(PO_SOURCES))("source %s : octet pour octet la livraison PO", (file, sha) => {
    const bytes = readFileSync(path.join(ROOT, "assets/offrandes-intemporel-v1/source", file));
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(sha);
  });

  it.each(COMPOSITIONS)("%s : chaque image référencée existe en AVIF et en WebP servis", (_, C) => {
    const bases = [C.fond, ...UNIVERSAL_OFFERING_KINDS.flatMap((k) => [C.scenes[k].object, C.scenes[k].flame?.image].filter((b) => b !== undefined))];
    for (const base of bases) {
      expect(base.startsWith("/assets/offrandes/v1/")).toBe(true);
      for (const ext of [".avif", ".webp"]) expect(existsSync(path.join(ROOT, "public", `${base}${ext}`))).toBe(true);
    }
  });

  it("le fond de chaque variante est le sien (aucun fond partagé)", () => {
    const fonds = COMPOSITIONS.map(([, C]) => C.fond);
    expect(new Set(fonds).size).toBe(4);
  });
});

describe("Offrandes V1 — géométrie des maquettes validées", () => {
  it.each(COMPOSITIONS)("%s : canevas du fond, bougie seule à porter flamme, halo et lueur", (name, C) => {
    expect(C.canvas).toEqual(name.startsWith("mobile") ? { width: 941, height: 1672 } : { width: 1670, height: 942 });
    expect(C.scenes.bougie.flame).toBeDefined();
    expect(C.scenes.bougie.halo).toBeDefined();
    expect(C.scenes.bougie.wax).toBeDefined();
    for (const k of ["lys", "coeur"] as const) {
      expect(C.scenes[k].flame).toBeUndefined();
      expect(C.scenes[k].halo).toBeUndefined();
    }
  });

  it.each(COMPOSITIONS)("%s : la base de la flamme est sur l'axe de la mèche (≤ 1 px de canevas)", (_, C) => {
    const { flame } = C.scenes.bougie;
    // Base de la flamme dans son image : x 782 / 1536, y 935 / 1024 (mesuré).
    const baseX = flame!.box.left + (782 / 1536) * flame!.box.width;
    const baseY = flame!.box.top + (935 / 1024) * flame!.box.height;
    expect(Math.abs(baseX - flame!.wick[0])).toBeLessThanOrEqual(1);
    expect(Math.abs(baseY - flame!.wick[1])).toBeLessThanOrEqual(1);
  });

  it.each(COMPOSITIONS)("%s : textes et bouton bornés au papier libre", (_, C) => {
    for (const k of UNIVERSAL_OFFERING_KINDS) {
      const s = C.scenes[k];
      expect(s.confirmation.textMaxWidth).toBeGreaterThan(0);
      // Le bouton des maquettes (246 px de canevas) tient dans sa largeur libre.
      expect(s.buttonMaxWidth).toBeGreaterThanOrEqual(246);
      expect(s.confirmation.lines.join(" ")).toBe(CONFIRMATIONS[k]);
    }
  });
});

describe("Offrandes V1 — Lot 2 : scène de confirmation recomposée (V2 validée PO)", () => {
  it.each(COMPOSITIONS)("%s : phrase sous le titre, objet à sa taille, invitation puis champ et bouton sous l'objet, dans le canevas", (name, C) => {
    const L = C.confirmationLayout;
    const mobile = name.includes("mobile");
    expect(L.arrangement).toBe(mobile ? "column" : "row");
    // La phrase émotionnelle sous le grand titre (« pour sa mémoire »).
    expect(L.phraseBaseline).toBeGreaterThan(C.header.script.baseline + 30);
    for (const k of UNIVERSAL_OFFERING_KINDS) {
      const s = C.scenes[k];
      // Les images d'objet ont des marges transparentes (lueur du cœur) : on
      // borne le CENTRE de l'objet, et la flamme, entre la phrase et l'invitation.
      const center = s.box.top + s.lift + s.box.height / 2;
      expect(center, `${name} ${k}`).toBeGreaterThan(L.phraseBaseline + 100);
      expect(center, `${name} ${k}`).toBeLessThan(L.inviteBaseline - 100);
      if (s.flame !== undefined) expect(s.flame.box.top + s.lift, `${name} flamme`).toBeGreaterThan(L.phraseBaseline);
      expect(s.box.top + s.lift + s.box.height, `${name} ${k}`).toBeLessThan(L.inviteBaseline + 20);
    }
    expect(L.inviteBaseline).toBeLessThan(L.actionsTop);
    if (mobile) {
      expect(L.buttonTop).toBeGreaterThan(L.actionsTop);
      // Marge de sécurité sous le bouton (62 px de canevas) avant le bas de la carte.
      expect(C.canvas.height - (L.buttonTop! + 62)).toBeGreaterThanOrEqual(400);
    } else {
      expect(L.buttonTop).toBeUndefined();
      expect(C.canvas.height - (L.actionsTop + 62)).toBeGreaterThanOrEqual(55);
    }
    // Champ V2 : largeur réduite (≈ −17 %), cible tactile ≥ 44 px en Mobile.
    expect(L.fieldWidth).toBeGreaterThanOrEqual(190);
    expect(L.fieldWidth).toBeLessThanOrEqual(200);
    expect(L.fieldHeight).toBeGreaterThanOrEqual(mobile ? 44 : 40);
  });

  it("le champ V2 : matière translucide, filet bronze, indication bronze — jamais de blanc opaque", async () => {
    const { OFFERINGS_V1_INK } = await import("@/config/symbolic-offerings-v1-tokens");
    for (const variant of ["light", "dark"] as const) {
      const ink = OFFERINGS_V1_INK[variant];
      const alpha = Number(ink.fieldFill.match(/\/ ([\d.]+)\)$/)?.[1]);
      expect(alpha, variant).toBeGreaterThan(0);
      expect(alpha, variant).toBeLessThanOrEqual(0.4);
    }
    const css = readFileSync(path.join(import.meta.dirname, "SymbolicOfferingsSceneV1.module.css"), "utf8");
    const field = css.slice(css.indexOf(".field {"), css.indexOf("}", css.indexOf(".field {")));
    expect(field).toContain("font-size: 16px"); // pas de zoom automatique sur iPhone
    expect(field).toContain("box-shadow: none");
    expect(field).toContain("border: 1px solid var(--field-line)");
  });
});

describe("Offrandes V1 — rendu", () => {
  it.each(UNIVERSAL_OFFERING_KINDS.flatMap((g) => (["light", "dark"] as const).map((v) => [g, v] as const)))(
    "%s %s : une seule offrande, textes vivants validés, bouton réel",
    (offering, variant) => {
      const { container } = render(<SymbolicOfferingsSceneV1 offering={offering} skinVariant={variant} />);
      for (const layout of ["mobile", "desktop"]) {
        const scene = screen.getByTestId(`offerings-v1-${layout}`);
        const q = within(scene);
        expect(q.getByRole("heading", { level: 2 }).textContent).toBe("Un geste pour sa mémoire");
        expect(q.getByText("HERITAGE")).toBeTruthy();
        expect(q.getByText("HOMMAGE INTEMPOREL")).toBeTruthy();
        expect(scene.querySelector("[data-focus=confirmation]")!.textContent!.replace(/\s+/g, " ").trim()).toBe(CONFIRMATIONS[offering]);
        expect(q.getByRole("button", { name: "Poursuivre la visite" })).toBeTruthy();
        // Une seule offrande : son image, et la flamme pour la bougie ; les
        // ombres sont sa silhouette en masque, aucune autre offrande.
        const objects = [...scene.querySelectorAll("img")].map((i) => i.getAttribute("src")).filter((s) => s!.includes("/objets/"));
        const own = `/assets/offrandes/v1/objets/${offering}.webp`;
        expect(objects.filter((s) => s === own)).toHaveLength(1);
        expect(objects.filter((s) => s !== own)).toEqual(offering === "bougie" ? ["/assets/offrandes/v1/objets/flamme.webp"] : []);
        const masks = [...scene.querySelectorAll<HTMLElement>("[style*='--mask-webp']")].map((m) => m.style.getPropertyValue("--mask-webp"));
        expect(new Set(masks)).toEqual(new Set([`url("/assets/offrandes/v1/objets/${offering}.webp")`]));
        // Les cartes restent dans le DOM, inertes et invisibles pour la lecture.
        const cards = scene.querySelector("[data-provisional=cards-state]")!;
        expect(cards.hasAttribute("inert")).toBe(true);
        expect(cards.getAttribute("aria-hidden")).toBe("true");
        expect(q.queryByRole("button", { name: /Allumer une bougie/ })).toBeNull();
      }
      expect(container.textContent).not.toMatch(/jardin/);
      expect(container.querySelector(`[data-heritage-skin-variant="${variant}"]`)).not.toBeNull();
    },
  );

  it("images décoratives : alternative vide, AVIF proposé avant le WebP", () => {
    const { container } = render(<SymbolicOfferingsSceneV1 offering="lys" skinVariant="light" />);
    for (const img of container.querySelectorAll("img")) expect(img.getAttribute("alt")).toBe("");
    for (const picture of container.querySelectorAll("picture")) {
      expect(picture.querySelector("source")!.getAttribute("type")).toBe("image/avif");
    }
  });

  it("titre de page en h1 sur demande", () => {
    render(<SymbolicOfferingsSceneV1 offering="coeur" skinVariant="dark" headingLevel="page" />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(2);
  });
});

describe("Offrandes V1 — registre (M3 : Preview du Builder seulement)", () => {
  it("une rubrique branchée sur ce composant, plus aucune réservation", () => {
    expect(RENDERER_KEYS).toContain("SymbolicOfferingsV1Section");
    // 13-L5-B : un seul moteur pour les deux collections (l'Épure en est un habit).
    expect(SECTION_RENDERERS.symbolicOfferings).toEqual({ intemporel: "SymbolicOfferingsV1Section", epure: "SymbolicOfferingsV1Section" });
    expect(RESERVED_MEMORIAL_SLOTS).toEqual([]);
  });

  it("jamais dans les listes du shell historique (enabled_sections et sa contrainte CHECK)", () => {
    for (const list of Object.values(EDITORIAL_CONTEXT_SECTIONS)) {
      expect(list.map((section) => section.id)).not.toContain("symbolicOfferings");
    }
  });
});

describe("Offrandes V1 — état « cartes » Mobile Dark (M3.1)", () => {
  it("descriptions remontées : 40 px de canevas sous chaque titre, au-dessus du bord du papier", () => {
    // Bord inférieur du papier sous la dernière ligne, mesuré sur le décor validé.
    const PAPER_BOTTOM = { lys: 863, bougie: 856, coeur: 1276 } as const;
    for (const card of OFFERINGS_V1_TOKENS.dark.mobile.selection.cards) {
      expect(card.description.baseline - card.title.baseline, card.kind).toBe(40);
      const last = card.description.baseline + (card.description.lines.length - 1) * card.description.step;
      expect(last, card.kind).toBeLessThan(PAPER_BOTTOM[card.kind as UniversalOfferingKind] - 10);
    }
  });
});

describe("Offrandes V1 — textes FR / EN / ES (F1)", () => {
  it("le FR est exactement celui des compositions validées (lignes des jetons)", () => {
    const fr = OFFERINGS_V1_TEXTS.fr;
    for (const variant of ["light", "dark"] as const) {
      for (const layout of ["mobile", "desktop"] as const) {
        const C = OFFERINGS_V1_TOKENS[variant][layout];
        expect(fr.layouts[layout].intro, `${variant} ${layout}`).toEqual(C.selection.intro.lines);
        expect(fr.layouts[layout].footer, `${variant} ${layout}`).toEqual(C.selection.footer.lines);
        for (const card of C.selection.cards) {
          expect([fr.cards[card.kind].title], card.kind).toEqual(card.title.lines);
          expect(fr.cards[card.kind].description, card.kind).toEqual(card.description.lines);
        }
        for (const kind of UNIVERSAL_OFFERING_KINDS) {
          expect(fr.layouts[layout].confirmations[kind], `${variant} ${layout} ${kind}`).toEqual(C.scenes[kind].confirmation.lines);
        }
      }
    }
    expect(fr.failure).toBe("Votre geste n’a pas pu être enregistré.");
    expect(fr.retry).toBe("Réessayer");
  });

  it("EN et ES gardent les lignes imposées du FR et la signature HERITAGE", () => {
    const fr = OFFERINGS_V1_TEXTS.fr;
    for (const language of ["en", "es"] as const) {
      const t = OFFERINGS_V1_TEXTS[language];
      expect([t.heritage, t.subtitle]).toEqual(["HERITAGE", "HOMMAGE INTEMPOREL"]);
      for (const layout of ["mobile", "desktop"] as const) {
        expect(t.layouts[layout].intro.length).toBe(fr.layouts[layout].intro.length);
        expect(t.layouts[layout].footer.length).toBe(fr.layouts[layout].footer.length);
        for (const kind of UNIVERSAL_OFFERING_KINDS) {
          expect(t.layouts[layout].confirmations[kind].length, `${language} ${layout} ${kind}`).toBe(fr.layouts[layout].confirmations[kind].length);
        }
      }
      for (const kind of UNIVERSAL_OFFERING_KINDS) expect(t.cards[kind].description.length).toBe(fr.cards[kind].description.length);
    }
    expect(OFFERINGS_V1_TEXTS.en.script).toBe("in remembrance");
  });
});
