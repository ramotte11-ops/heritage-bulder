// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CONTRIBUTIONS_FRAMES } from "@/config/contributions-master-measurements";
import { bodyLineCapacity, CONTRIBUTIONS_RENDER_ASSETS } from "@/config/contributions-render-v1";
import { ContributionsSceneDesktop, deckledEdge, SIGNATURE_MIN_SCALE, type ContributionContent } from "@/components/memorial/contributions/ContributionsSceneDesktop";
import { solveContributionsScene } from "@/lib/memorial/contributions/contributions-scene";
import { DEMO_CLOSING, DEMO_SUBTITLE, DEMO_TITLE, demoContributions } from "@/lib/memorial/contributions/demo-contributions";

/**
 * M5-A — premier rendu Desktop des Contributions des proches : la scène
 * affiche ce que le moteur M4.2 a résolu (rien n'est recalculé), avec ses
 * éléments graphiques présents dans le dépôt.
 */

afterEach(cleanup);

const publicFile = (src: string) => path.join(process.cwd(), "public", src);

function renderScene(combo: string, theme: "light" | "dark" = "light") {
  const items = demoContributions(combo);
  const scene = solveContributionsScene(items, { frame: "desktop", theme });
  const contents: Record<string, ContributionContent> = Object.fromEntries(items.map((it) => [it.id, it.content]));
  const view = render(
    <ContributionsSceneDesktop theme={theme} placements={scene.placements} contents={contents} viewAll={scene.viewAll} title={DEMO_TITLE} subtitle={DEMO_SUBTITLE} closing={DEMO_CLOSING} />,
  );
  return { scene, view };
}

describe("M5-A Contributions — éléments graphiques", () => {
  it("chaque élément référencé existe dans public/", () => {
    const a = CONTRIBUTIONS_RENDER_ASSETS;
    const all = [a.background.light, a.background.dark, ...Object.values(a.paper), a.emblem.light, a.emblem.dark, a.dividerSprig.light, a.dividerSprig.dark, a.storySprig, a.condolenceSprig];
    for (const src of all) expect(existsSync(publicFile(src)), src).toBe(true);
  });

  it("les fonds sont les fonds vierges Desktop de la PO, au repère des Masters (1671 × 941)", () => {
    for (const src of [CONTRIBUTIONS_RENDER_ASSETS.background.light, CONTRIBUTIONS_RENDER_ASSETS.background.dark]) {
      const png = readFileSync(publicFile(src));
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([CONTRIBUTIONS_FRAMES.desktop.width, CONTRIBUTIONS_FRAMES.desktop.height]);
    }
  });
});

describe("M5-A Contributions — scène rendue", () => {
  it("R C R P : quatre contributions, chacune avec son identité graphique, à l'ancrage du moteur", () => {
    const { scene, view } = renderScene("RCRP");
    const cards = view.container.querySelectorAll("[data-contribution]");
    expect(cards).toHaveLength(4);
    expect([...cards].map((c) => c.getAttribute("data-format")).sort()).toEqual(["condolence", "polaroid", "story-tall", "story-wide"]);
    for (const p of scene.placements) expect(view.container.querySelector(`[data-anchor="${p.anchorId}"]`)).not.toBeNull();
    expect(screen.getByText("Marie et Pierre")).toBeTruthy();
    expect(screen.getByText("Nos dimanches au jardin.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Laisser un message" })).toBeTruthy();
    // 13-L6 (arbitrage PO) : quatre contributions tiennent dans la scène, « Voir tous » dès la cinquième.
    expect(screen.queryByRole("button", { name: /Voir tous les messages/ })).toBeNull();
  });

  it("quatre condoléances : quatre cartes bleu pétrole, signatures distinctes", () => {
    const { view } = renderScene("CCCC", "dark");
    const cards = [...view.container.querySelectorAll("[data-contribution]")];
    expect(cards.map((c) => c.getAttribute("data-format"))).toEqual(["condolence", "condolence", "condolence", "condolence"]);
    for (const name of ["Marie et Pierre", "La famille Durand", "Hélène et Jacques", "Les voisins du Clos"]) expect(screen.getByText(name)).toBeTruthy();
  });

  it("1 à 3 contributions : pas de « Voir tous les messages »", () => {
    renderScene("CRP");
    expect(screen.queryByRole("button", { name: /Voir tous les messages/ })).toBeNull();
  });

  it("l'ordre de peinture est la profondeur du moteur", () => {
    const { scene, view } = renderScene("PRPP");
    const z = [...view.container.querySelectorAll<HTMLElement>("[data-contribution]")].map((li) => Number(li.style.zIndex));
    expect(z).toEqual([...scene.placements.map((p) => p.zIndex)].sort((a, b) => a - b));
  });
});

describe("M5-A Contributions — textes", () => {
  it("le corps n'est jamais réduit : la capacité est un nombre entier de lignes au corps nominal", () => {
    expect(bodyLineCapacity(228, 24)).toBe(7);
    expect(bodyLineCapacity(146, 24)).toBe(4);
    expect(bodyLineCapacity(10, 24)).toBe(0);
    expect(bodyLineCapacity(0, 24)).toBe(0);
  });

  it("bord déchiré : déterministe, toujours à l'intérieur du papier", () => {
    const a = deckledEdge("demo-0-R", 389, 356);
    expect(deckledEdge("demo-0-R", 389, 356)).toBe(a);
    expect(deckledEdge("demo-1-R", 389, 356)).not.toBe(a);
    const values = [...a.matchAll(/(-?[\d.]+)%/g)].map((m) => Number(m[1]));
    for (const v of values) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(100);
    }
  });
});

describe("A15 — Desktop : le Polaroid ouvre la photographie en grand", () => {
  beforeAll(() => {
    // jsdom n'implémente pas la fenêtre modale : ouverture simulée par l'attribut `open`.
    const proto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal?: () => void };
    if (typeof proto.showModal !== "function") {
      proto.showModal = function (this: HTMLDialogElement) {
        this.setAttribute("open", "");
      };
    }
  });

  const photoButtons = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>("[data-open-photo]")];

  it("chaque Polaroid porte un bouton nommé qui annonce une fenêtre ; les cartes de texte n'en ont pas", () => {
    const { view } = renderScene("RCRP");
    const buttons = photoButtons(view.container);
    expect(buttons).toHaveLength(1);
    expect(buttons[0].closest("[data-contribution]")?.getAttribute("data-format")).toBe("polaroid");
    expect(buttons[0].getAttribute("aria-haspopup")).toBe("dialog");
    expect(buttons[0].getAttribute("aria-label")).toMatch(/^Voir la photographie de /);
    for (const card of view.container.querySelectorAll('[data-format^="story"], [data-format="condolence"]')) expect(card.querySelector("[data-open-photo]")).toBeNull();
  });

  it("le Polaroid de la scène n'est pas modifié : même figure, même photo, même légende ; bouton transparent par-dessus", () => {
    const { view } = renderScene("PPPP");
    for (const b of photoButtons(view.container)) {
      const card = b.parentElement!;
      expect(card.querySelector("figure img")).not.toBeNull();
      expect(card.querySelector("figcaption")).not.toBeNull();
      // Le bouton est un frère de la figure, sans contenu visible.
      expect(b.previousElementSibling?.tagName).toBe("FIGURE");
      expect(b.textContent).toBe("");
    }
  });

  it("clic : la photographie entière s'ouvre dans la visionneuse (sans cadre) ; « Fermer » rend le focus au Polaroid", () => {
    const { view } = renderScene("PPPP");
    const all = demoContributions("PPPP");
    const button = photoButtons(view.container)[0];
    fireEvent.click(button);
    const d = document.querySelector<HTMLDialogElement>("dialog[data-contribution-photo-viewer]")!;
    expect(d.hasAttribute("open")).toBe(true);
    expect(view.container.contains(d)).toBe(false);
    const img = d.querySelector("img")!;
    const content = all.map((c) => c.content).find((c) => c.photo?.src === img.getAttribute("src"))!;
    expect(content).toBeTruthy();
    expect([img.getAttribute("width"), img.getAttribute("height")]).toEqual([String(content.photo!.width), String(content.photo!.height)]);
    expect(d.querySelector("figcaption")?.textContent).toContain(content.author);
    expect(document.activeElement?.hasAttribute("data-photo-viewer-close")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Fermer/ }));
    expect(document.querySelector("dialog[data-contribution-photo-viewer]")).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("photographie retirée pendant l'ouverture : la visionneuse se ferme et le défilement est rétabli", () => {
    const items = demoContributions("PPPP");
    const scene = solveContributionsScene(items, { frame: "desktop", theme: "light" });
    const contents: Record<string, ContributionContent> = Object.fromEntries(items.map((it) => [it.id, it.content]));
    const props = { theme: "light" as const, placements: scene.placements, viewAll: scene.viewAll, title: DEMO_TITLE, subtitle: DEMO_SUBTITLE, closing: DEMO_CLOSING };
    const view = render(<ContributionsSceneDesktop {...props} contents={contents} />);
    const button = photoButtons(view.container)[0];
    const anchor = button.closest("[data-anchor]")!.getAttribute("data-anchor");
    const itemId = scene.placements.find((p) => p.anchorId === anchor)!.itemId;
    fireEvent.click(button);
    expect(document.querySelector("dialog[data-contribution-photo-viewer]")).not.toBeNull();
    expect(document.documentElement.style.overflow).toBe("hidden");
    view.rerender(<ContributionsSceneDesktop {...props} contents={{ ...contents, [itemId]: { ...contents[itemId], photo: null } }} />);
    expect(document.querySelector("dialog[data-contribution-photo-viewer]")).toBeNull();
    expect(document.documentElement.style.overflow).toBe("");
  });

  it("Échap ferme la visionneuse et débloque le défilement", () => {
    const { view } = renderScene("RCRP");
    fireEvent.click(photoButtons(view.container)[0]);
    expect(document.documentElement.style.overflow).toBe("hidden");
    fireEvent(document.querySelector("dialog[data-contribution-photo-viewer]")!, new Event("cancel", { cancelable: true }));
    expect(document.querySelector("dialog[data-contribution-photo-viewer]")).toBeNull();
    expect(document.documentElement.style.overflow).toBe("");
  });
});


describe("13-B.13 — bouton seul et signatures longues", () => {
  const items = demoContributions("CRP");
  const contents = Object.fromEntries(items.map((it) => [it.id, it.content])) as Record<string, ContributionContent>;
  const scene = solveContributionsScene(items, { frame: "desktop", theme: "light" });
  const draw = (over: { theme?: "light" | "dark"; viewAll?: boolean; contents?: Record<string, ContributionContent> } = {}) =>
    render(<ContributionsSceneDesktop theme={over.theme ?? "light"} placements={scene.placements} contents={over.contents ?? contents} viewAll={over.viewAll ?? false} title={DEMO_TITLE} subtitle={DEMO_SUBTITLE} closing={DEMO_CLOSING} />);
  const span = (el: HTMLElement) => [el.style.left, el.style.width].map((v) => Number(/\* ([\d.]+)/.exec(v)![1]));

  it.each(["light", "dark"] as const)("%s : seul, « Laisser un message » est centré ; à deux, il garde la place du Master", (theme) => {
    draw({ theme });
    const [x, width] = span(screen.getByRole("button", { name: "Laisser un message" }));
    expect(x + width / 2).toBeCloseTo(CONTRIBUTIONS_FRAMES.desktop.width / 2, 1);
    cleanup();
    draw({ theme, viewAll: true });
    expect(span(screen.getByRole("button", { name: "Laisser un message" }))).toEqual(theme === "light" ? [402, 430] : [399, 423]);
  });

  it("une signature trop longue se réduit, puis se coupe ; le nom entier reste accessible", () => {
    const real = window.getComputedStyle;
    // Le texte fait 9 px par caractère, la ligne 200 px.
    vi.spyOn(window, "getComputedStyle").mockImplementation((el) => {
      const isLine = (el as HTMLElement).tagName === "SPAN" && el.parentElement?.tagName === "P";
      const isZone = (el as HTMLElement).tagName === "P" && el.firstElementChild?.tagName === "SPAN";
      return isLine || isZone ? ({ width: `${isLine ? (el.textContent ?? "").length * 9 : 200}px`, lineHeight: "20px" } as CSSStyleDeclaration) : real(el);
    });
    const [first, second] = scene.placements.filter((p) => p.layout.kind === "card");
    const long = "Marie-Hélène de La Rochefo"; // 26 caractères : 234 px
    const longer = "Marie-Hélène de La Rochefoucauld-Montmorency et toute la famille";
    draw({ contents: { ...contents, [first.itemId]: { ...contents[first.itemId], author: long }, [second.itemId]: { ...contents[second.itemId], author: longer } } });
    vi.restoreAllMocks();
    const scaled = screen.getByText(long);
    expect(Number(scaled.dataset.signatureScale)).toBeGreaterThan(0.8);
    expect(scaled.title).toBe("");
    const cut = screen.getByText(longer);
    expect(Number(cut.dataset.signatureScale)).toBe(SIGNATURE_MIN_SCALE);
    expect(cut.title).toBe(longer);
    expect(document.querySelector(`article[aria-label*="${longer}"]`)).not.toBeNull();
    cleanup();
    draw();
    expect(document.querySelector("[data-signature-scale]")).toBeNull();
  });
});
