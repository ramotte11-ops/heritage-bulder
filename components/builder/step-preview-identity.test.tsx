// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { ContributionsPreparation } from "./ContributionsPreparation";
import { stepPreviewIdentity } from "./step-preview-identity";

vi.mock("next/font/google", () => ({
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
}));

/** 13-B.13 — l'aperçu d'une étape porte l'identité déjà choisie, sans second moteur. */

afterEach(cleanup);

describe("stepPreviewIdentity", () => {
  it("universel : aucune composition ; Épure : habit Épure ; culture : sa composition", () => {
    expect(stepPreviewIdentity({ skin: "intemporel", artisticUniverse: null })).toEqual({ epure: false, video: null, contributions: null });
    expect(stepPreviewIdentity({ skin: "epure", artisticUniverse: null })).toEqual({ epure: true, video: null, contributions: null });
    const juif = stepPreviewIdentity({ skin: "epure", artisticUniverse: "juif" });
    expect([juif.epure, juif.video?.id, juif.contributions?.id]).toEqual([true, "epure-juif", "epure-juif"]);
  });

  it("sans identité connue, l'illustration universelle", () => {
    for (const unknown of [{}, { skin: "autre" }, { skin: "epure", artisticUniverse: "inconnu" }]) expect(stepPreviewIdentity(unknown)).toEqual({ epure: false, video: null, contributions: null });
  });
});

describe("A15 — l'aperçu des Contributions", () => {
  const draw = (identity: { skin?: string; artisticUniverse?: string }) => {
    const onChange = vi.fn();
    const { container } = render(<ContributionsPreparation language="fr" skinVariant="light" features={{ condolences: true, stories: true, photos: true }} onChange={onChange} {...identity} />);
    const scene = container.querySelector("[data-contributions-scene]");
    expect(onChange).not.toHaveBeenCalled();
    return [scene?.getAttribute("data-theme-variant"), scene?.getAttribute("data-composition")];
  };
  it("suit la collection et l'univers", () => {
    expect(draw({})).toEqual(["light", null]);
    cleanup();
    expect(draw({ skin: "epure" })).toEqual(["epure", null]);
    cleanup();
    expect(draw({ skin: "intemporel", artisticUniverse: "musulman" })).toEqual(["light", "intemporel-musulman"]);
  });
});
