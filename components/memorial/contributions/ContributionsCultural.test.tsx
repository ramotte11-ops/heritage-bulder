import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CONTRIBUTIONS_COMPOSITIONS, type ContributionsComposition } from "@/config/contributions-compositions";
import { CONTRIBUTIONS_MOBILE_LAYOUTS } from "@/config/contributions-mobile-v1";
import { builderDemoScene } from "@/lib/memorial/contributions/builder-demo";
import { ContributionsSceneDesktop } from "./ContributionsSceneDesktop";
import { ContributionsSceneEmpty } from "./ContributionsSceneEmpty";
import { ContributionsSceneMobileP1 } from "./ContributionsSceneMobileP1";
import { ContributionsCompositionProvider } from "./contributions-composition";

vi.mock("server-only", () => ({}));

/**
 * 13-B.12 — la culture habille le pourtour ; les cartes sont, au caractère
 * près, celles de la rubrique universelle.
 */
const ALL: ContributionsComposition[] = Object.values(CONTRIBUTIONS_COMPOSITIONS);
const TEXTS = { title: "Contributions des proches", subtitle: "Souvenirs partagés.", closing: "Merci." };

function scene(theme: "light" | "epure", frame: "desktop" | "mobile", composition: ContributionsComposition | null) {
  const demo = builderDemoScene(frame, theme);
  if (!demo) throw new Error("démonstration non composée");
  const props = { theme, placements: demo.placements, contents: demo.contents, viewAll: true, ...TEXTS };
  return renderToStaticMarkup(
    <ContributionsCompositionProvider value={composition}>
      {frame === "desktop" ? <ContributionsSceneDesktop {...props} /> : <ContributionsSceneMobileP1 {...props} layout={CONTRIBUTIONS_MOBILE_LAYOUTS["grille-2x2"]} />}
    </ContributionsCompositionProvider>,
  );
}
const cards = (html: string) => html.slice(html.indexOf("<ul"), html.indexOf("</ul>"));
const CASES = ALL.flatMap((composition) => (["desktop", "mobile"] as const).map((frame) => ({ id: `${composition.id} ${frame}`, composition, frame })));

describe("13-B.12 — rubrique culturelle", () => {
  it.each(CASES)("$id : cartes identiques, aucune marque, ressources du seul format affiché", ({ composition, frame }) => {
    const theme = composition.collection === "epure" ? "epure" : "light";
    const universal = scene(theme, frame, null);
    const cultural = scene(theme, frame, composition);
    expect(cards(universal).length).toBeGreaterThan(500);
    expect(cards(cultural)).toBe(cards(universal));
    expect(universal).toMatch(/embleme/);
    expect(cultural).not.toMatch(/embleme|\/fonds\//);
    expect(cultural).toContain(composition[frame].top);
    expect(cultural).not.toContain(composition[frame === "desktop" ? "mobile" : "desktop"].top);
    for (const action of ["leave-message"]) expect(cultural).toContain(`data-action="${action}"`);
    expect(cultural).toContain(TEXTS.title);
  });

  it.each(CASES)("$id : état vide, sans marque ni carte fictive", ({ composition, frame }) => {
    const html = renderToStaticMarkup(
      <ContributionsCompositionProvider value={composition}>
        <ContributionsSceneEmpty frame={frame} theme={composition.collection === "epure" ? "epure" : "light"} {...TEXTS} />
      </ContributionsCompositionProvider>,
    );
    expect(html).toContain("data-empty-card");
    expect(html).toContain(composition[frame].bottom);
    expect(html).not.toMatch(/embleme|\/fonds\//);
    expect(html).not.toContain("data-contribution=");
    expect(html).toContain('data-action="leave-message"');
  });
});
