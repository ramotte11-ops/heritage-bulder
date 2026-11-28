// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { useState } from "react";
import { contributionsLabels } from "@/lib/memorial/contributions/contributions-labels";
import { ContributionsLabelsProvider } from "@/components/memorial/contributions/contributions-labels-context";
import { ContributionPhotoViewer, lockPageScroll, photoSize } from "@/components/memorial/contributions/ContributionPhotoViewer";

/** A15 — visionneuse des photographies des Contributions (option A : la photo seule, en grand). */

beforeAll(() => {
  // jsdom n'implémente pas la fenêtre modale : ouverture simulée par l'attribut `open`.
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal?: () => void };
  if (typeof proto.showModal !== "function") {
    proto.showModal = function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
  }
});

afterEach(() => {
  cleanup();
  document.documentElement.style.overflow = "";
  document.body.style.paddingRight = "";
});

const PORTRAIT = { src: "https://storage.test/portrait.webp", width: 1500, height: 2000 };
const LANDSCAPE = { src: "https://storage.test/paysage.webp", width: 2000, height: 1500 };

/** Un hôte minimal : un Polaroid (bouton) qui ouvre la visionneuse et reprend le focus, comme les scènes. */
function Host({ photo = LANDSCAPE, caption = "Été 1962, à Étretat" as string | null, onError }: { photo?: typeof LANDSCAPE; caption?: string | null; onError?: () => void }) {
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  return (
    <>
      <button type="button" data-test-trigger="" onClick={(e) => setTrigger(e.currentTarget)}>
        Polaroid
      </button>
      {trigger ? (
        <ContributionPhotoViewer
          photo={photo}
          author="Marie"
          caption={caption}
          trigger={trigger}
          onClose={() => {
            setTrigger(null);
            trigger.focus();
          }}
          onPhotoError={onError}
        />
      ) : null}
    </>
  );
}

const viewer = () => document.querySelector<HTMLDialogElement>("dialog[data-contribution-photo-viewer]");
const open = () => fireEvent.click(document.querySelector<HTMLButtonElement>("[data-test-trigger]")!);

describe("A15 — visionneuse photographique des Contributions", () => {
  it("s'ouvre en fenêtre modale, hors de la scène, focus sur « Fermer »", () => {
    const view = render(<Host />);
    open();
    const d = viewer();
    expect(d?.hasAttribute("open")).toBe(true);
    expect(d?.getAttribute("data-contribution-reading")).toBe("photo");
    expect(view.container.contains(d)).toBe(false);
    expect(document.activeElement?.hasAttribute("data-photo-viewer-close")).toBe(true);
    expect(d?.getAttribute("aria-labelledby")).toBeTruthy();
    expect(document.getElementById(d!.getAttribute("aria-labelledby")!)?.textContent).toBe("Photographie partagée par Marie");
  });

  it("option A : la photographie SEULE (aucun papier Polaroid), légende et auteur dessous", () => {
    render(<Host />);
    open();
    const d = viewer()!;
    const img = d.querySelector("img")!;
    expect(img.getAttribute("src")).toBe(LANDSCAPE.src);
    expect(img.getAttribute("alt")).toBe("Été 1962, à Étretat");
    expect(d.querySelector("figcaption")?.textContent).toBe("Été 1962, à ÉtretatMarie");
    // Aucun habillage Polaroid : ni papier en image de fond, ni ruban.
    for (const el of d.querySelectorAll<HTMLElement>("*")) expect(el.style.backgroundImage).toBe("");
    expect(d.innerHTML).not.toMatch(/polaroid|tape/i);
  });

  it("sans légende : texte alternatif descriptif, auteur seul", () => {
    render(<Host caption={null} />);
    open();
    const d = viewer()!;
    expect(d.querySelector("img")?.getAttribute("alt")).toBe("Photographie partagée par Marie");
    expect(d.querySelector("figcaption")?.textContent).toBe("Marie");
  });

  it("portrait et paysage : dimensions réelles transmises, jamais recadrées (contain, dimensions automatiques)", () => {
    for (const photo of [PORTRAIT, LANDSCAPE]) {
      render(<Host photo={photo} />);
      open();
      const img = viewer()!.querySelector("img")!;
      expect([img.getAttribute("width"), img.getAttribute("height")]).toEqual([String(photo.width), String(photo.height)]);
      // Grand format, proportions exactes : rapport largeur / hauteur imposé, largeur bornée par la fenêtre.
      expect(img.style.aspectRatio.replace(/\s/g, "")).toBe(`${photo.width}/${photo.height}`);
      cleanup();
    }
    expect(photoSize(PORTRAIT)?.width).toBe("min(min(94vw, 1600px), calc(calc(100dvh - 9rem) * 0.75))");
    expect(photoSize(LANDSCAPE)?.width).toBe("min(min(94vw, 1600px), calc(calc(100dvh - 9rem) * 1.3333))");
    expect(photoSize({ width: 0, height: 10 })).toBeUndefined();
    expect(photoSize({ width: Number.NaN, height: 10 })).toBeUndefined();
    const css = readFileSync(path.join(import.meta.dirname, "ContributionPhotoViewer.module.css"), "utf8");
    const photoRule = css.slice(css.indexOf(".photo {"), css.indexOf("}", css.indexOf(".photo {")));
    expect(photoRule).toMatch(/width:\s*auto/);
    expect(photoRule).toMatch(/height:\s*auto/);
    expect(photoRule).toMatch(/object-fit:\s*contain/);
    expect(photoRule).toMatch(/max-width:\s*min\(94vw, 1600px\)/);
    expect(photoRule).toMatch(/max-height:\s*calc\(100dvh - 9rem\)/);
    expect(css).toMatch(/::backdrop\s*{\s*background:\s*rgba\(16, 11, 7, 0\.66\)/);
  });

  it("« Fermer » ferme et rend le focus au Polaroid", () => {
    render(<Host />);
    open();
    fireEvent.click(screen.getByRole("button", { name: /Fermer/ }));
    expect(viewer()).toBeNull();
    expect(document.activeElement?.hasAttribute("data-test-trigger")).toBe(true);
  });

  it("Échap ferme (événement cancel de la fenêtre modale)", () => {
    render(<Host />);
    open();
    const cancel = new Event("cancel", { cancelable: true });
    fireEvent(viewer()!, cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(viewer()).toBeNull();
  });

  it("toucher le fond ferme ; toucher la photographie ou sa légende ne ferme pas", () => {
    render(<Host />);
    open();
    fireEvent.click(viewer()!.querySelector("img")!);
    fireEvent.click(viewer()!.querySelector("figcaption")!);
    expect(viewer()).not.toBeNull();
    fireEvent.click(viewer()!.querySelector("[data-photo-viewer-stage]")!);
    expect(viewer()).toBeNull();
    render(<Host />);
    open();
    fireEvent.click(viewer()!);
    expect(viewer()).toBeNull();
  });

  it("défilement de l'arrière-plan bloqué pendant l'ouverture, état d'origine restauré à la fermeture", () => {
    document.documentElement.style.overflow = "clip";
    render(<Host />);
    open();
    expect(document.documentElement.style.overflow).toBe("hidden");
    fireEvent.click(screen.getByRole("button", { name: /Fermer/ }));
    expect(document.documentElement.style.overflow).toBe("clip");
  });

  it("verrou : la largeur de la barre de défilement est compensée (aucun décalage de la page), puis restaurée", () => {
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(window.innerWidth - 15);
    document.body.style.paddingRight = "4px";
    const release = lockPageScroll();
    expect(document.body.style.paddingRight).toBe("19px");
    release();
    expect(document.body.style.paddingRight).toBe("4px");
    vi.restoreAllMocks();
  });

  it("lien photo expiré : le renouvellement est demandé", () => {
    const onError = vi.fn();
    render(<Host onError={onError} />);
    open();
    fireEvent.error(viewer()!.querySelector("img")!);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("FR / EN / ES : bouton et titre dans la langue de l'hommage", () => {
    const expected = { fr: ["Fermer", "Photographie partagée par Marie"], en: ["Close", "Photograph shared by Marie"], es: ["Cerrar", "Fotografía compartida por Marie"] } as const;
    for (const lang of ["fr", "en", "es"] as const) {
      render(
        <ContributionsLabelsProvider value={contributionsLabels(lang)}>
          <Host caption={null} />
        </ContributionsLabelsProvider>,
      );
      open();
      const d = viewer()!;
      expect(d.querySelector("[data-photo-viewer-close]")?.textContent).toBe(`×${expected[lang][0]}`);
      expect(d.querySelector("img")?.getAttribute("alt")).toBe(expected[lang][1]);
      cleanup();
    }
  });
});
