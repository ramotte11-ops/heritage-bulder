// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ARTISTIC_CATALOGUE } from "@/config/artistic-catalogue";
import { MEMORIAL_SECTION_ORDER } from "@/config/memorial-section-order";
import { MemorialEnding } from "./MemorialEnding";

vi.mock("@/components/builder/fonts", () => ({ ebGaramondItalic: { variable: "italic" }, playfairDisplay: { variable: "serif" } }));
afterEach(cleanup);

const luminance = (hex: string) => [1, 3, 5]
  .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
  .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a: string, b: string) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};
const shown = (props: Partial<Parameters<typeof MemorialEnding>[0]> = {}) => {
  const { container } = render(<MemorialEnding after="testimonials" language="fr" skin="intemporel" skinVariant="light" {...props} />);
  const style = container.querySelector<HTMLElement>("[data-memorial-ending]")!.style;
  const read = (name: string) => style.getPropertyValue(name);
  return { paper: [read("--paper-mobile"), read("--paper-desktop")], ink: read("--ink"), rule: read("--rule") };
};

describe("07-MUSIQUE-C — la fin de composition", () => {
  it("sans chanson publique : la marque signe seule, sans aucun lien", () => {
    shown();
    expect(screen.getByRole("contentinfo").textContent).toBe("HERITAGEHommage");
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("avec une chanson publique : le signalement se lit en dernier, nommé et suivi comme un lien", () => {
    shown({ reportHref: "/hommage/elise/musique/signaler" });
    const link = screen.getByRole("link", { name: "Signaler la musique" });
    expect(link.getAttribute("href")).toBe("/hommage/elise/musique/signaler");
    expect(link.getAttribute("rel")).toBe("nofollow");
    expect(screen.getByRole("contentinfo").textContent).toBe("HERITAGEHommageSignaler la musique");
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it.each(ARTISTIC_CATALOGUE.flatMap(({ id, collection, universe }) => (["light", "dark"] as const).map((variant) => [id, variant, collection, universe] as const)))("%s, %s : après chaque rubrique, encre lisible sur son propre papier, filet visible", (id, skinVariant, skin, universe) => {
    for (const after of MEMORIAL_SECTION_ORDER) {
      // Comme l'assemblage : une composition universelle ne nomme aucun univers.
      const { paper, ink, rule } = shown({ after, skin, skinVariant, identity: universe === "universel" ? undefined : id });
      for (const ground of paper) {
        expect(contrast(ink, ground)).toBeGreaterThan(7);
        expect(contrast(rule, ground)).toBeGreaterThan(2);
      }
      cleanup();
    }
  });

  it("suit le papier de la dernière rubrique : sombre après un bas sombre, clair après un bas clair", () => {
    const night = (props: Parameters<typeof shown>[0]) => luminance(shown(props).paper[0]) < 0.05;
    expect(night({ after: "gallery" })).toBe(false);
    expect(night({ after: "story" })).toBe(true);
    expect(night({ after: "gallery", skinVariant: "dark" })).toBe(true);
    expect(night({ after: "video", skinVariant: "dark" })).toBe(false);
    expect(night({ after: "gallery", skin: "epure" })).toBe(false);
    expect(night({ after: "video", skin: "epure" })).toBe(true);
    expect(night({ after: "gallery", identity: "intemporel-juif" })).toBe(true);
    expect(night({ after: "story", identity: "intemporel-juif" })).toBe(false);
    expect(night({ after: "hero", skin: "epure", identity: "epure-juif" })).toBe(false);
    expect(night({ after: "story", skin: "epure", identity: "epure-juif" })).toBe(true);
  });

  it("un univers garde le papier clair de sa dernière rubrique, même en ambiance sombre ; l'Intemporel sombre reste sombre", () => {
    const universe = shown({ identity: "intemporel-musulman", skinVariant: "dark" });
    expect(luminance(universe.paper[0])).toBeGreaterThan(0.8);
    expect(luminance(shown({ skinVariant: "dark" }).paper[0])).toBeLessThan(0.02);
  });

  it("l'Épure a son propre papier, quelle que soit l'ambiance enregistrée", () => {
    const epure = shown({ skin: "epure" });
    expect(epure).not.toEqual(shown());
    expect(shown({ skin: "epure", skinVariant: "dark" })).toEqual(epure);
  });
});
