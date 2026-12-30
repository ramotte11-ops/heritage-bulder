// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { ARTISTIC_CATALOGUE, shownAmbiance, storedArtisticIdentity } from "@/config/artistic-catalogue";
import { commitA15 } from "@/lib/builder/guided-flow/contributions-step";
import { commitA16 } from "@/lib/builder/guided-flow/video-step";
import { assembleMemorial } from "@/lib/memorial/assembly/assemble-memorial";
import { fullAnnouncementWithTraditions } from "@/lib/memorial/assembly/test-fixtures";
import { withPublicVideoPlayback } from "@/lib/memorial/video/video-section";
import type { PublicContributionsInitial } from "@/lib/memorial/contributions/public-contribution-types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("next/font/google", () => ({
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
}));

const { ContributionsV1Section } = await import("@/components/memorial/contributions/ContributionsV1Section");
const { PublicContributionsProvider } = await import("@/components/memorial/contributions/contributions-host");
const { VideoHommageV1Section } = await import("@/components/memorial/video/VideoHommageV1Section");
const { PlacementsProvider } = await import("@/components/memorial/placements");
const { createPlacements, inlinePort } = await import("@/lib/memorial/contributions/placement/placement-client");
const { ContributionsPreparation } = await import("@/components/builder/ContributionsPreparation");

/**
 * 13-B.15 — les rubriques Contributions et Vidéo portent l'identité de
 * l'hommage sur chaque surface, par la VRAIE chaîne (valeurs enregistrées →
 * `assembleMemorial` → rubrique). L'aperçu complet montrait la rubrique
 * Essence pour les dix identités culturelles.
 */
const ALL = { condolences: true, stories: true, photos: true };
const PUBLIC: PublicContributionsInitial = {
  categories: ALL,
  total: 1,
  items: [{ id: "a", type: "condolence", authorName: "Anne", text: "Pensées", caption: null, publishedAt: "2026-11-01T10:00:00Z", photo: null }],
  sceneExtras: [],
  complete: true,
  nextCursor: null,
};
const VIDEO = { id: "v-1", title: "Son anniversaire", durationSeconds: 12 };

async function sectionsOf(stored: { skin: "intemporel" | "epure"; artisticUniverse: string | null }) {
  const a15 = commitA15(fullAnnouncementWithTraditions(), ALL);
  const a16 = a15.ok ? commitA16(a15.content, [VIDEO]) : a15;
  if (!a16.ok) throw new Error("contenu de test");
  const assembled = await assembleMemorial(
    { ...stored, skinVariant: "light", language: "fr", content: a16.content },
    { resolveMedia: async ({ mediaId }) => ({ mediaId, readUrl: "https://storage.test/p", width: 1000, height: 1200 }) },
  );
  if (assembled.status !== "assembled") throw new Error("assemblage");
  const contributions = assembled.sections.find((s) => s.rendererKey === "ContributionsV1Section");
  const video = withPublicVideoPlayback(assembled.sections, { "v-1": { hlsUrl: "https://stream.test/v.m3u8", posterUrl: "https://stream.test/v.jpg", mp4Url: null, expiresAt: "2999-01-01T00:00:00Z" } } as never, {}).find(
    (s) => s.rendererKey === "VideoHommageV1Section",
  );
  if (contributions?.rendererKey !== "ContributionsV1Section" || video?.rendererKey !== "VideoHommageV1Section") throw new Error("rubrique absente");
  return { contributions: contributions.props, video: video.props };
}

function screenIs(desktop: boolean) {
  window.matchMedia = ((query: string) => ({ matches: desktop && query === "(min-width: 64rem)", media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
  const width = desktop ? 1200 : 390;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ width, height: 800, top: 0, left: 0, right: width, bottom: 800, x: 0, y: 0, toJSON: () => ({}) } as DOMRect);
}

const look = (ui: ReactElement, scene: string) => {
  const node = render(ui).container.querySelector(scene);
  if (node === null) throw new Error(`rien n'est dessiné : ${scene}`);
  return node;
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const CASES = ARTISTIC_CATALOGUE.flatMap((identity) => (["mobile", "desktop"] as const).map((frame) => ({ identity, frame, id: identity.id })));

describe("13-B.15 — douze identités, Mobile et Desktop", () => {
  it("le catalogue porte bien douze identités", () => expect(ARTISTIC_CATALOGUE).toHaveLength(12));

  it.each(CASES)("$id, $frame : Contributions et Vidéo", async ({ identity, frame }) => {
    screenIs(frame === "desktop");
    const stored = storedArtisticIdentity(identity);
    const props = await sectionsOf(stored);
    const expected = identity.universe === "universel" ? null : identity.id;
    const theme = identity.collection === "epure" ? "epure" : "light";
    const scene = `[data-contributions-scene="${frame}"]`;
    const seen = (node: Element) => [node.getAttribute("data-theme-variant"), node.getAttribute("data-composition")];

    // Aperçu de l'étape, aperçu complet, aperçu d'un hommage publié, page publique.
    // L'étape reçoit l'ambiance de l'hommage, sombre pour une culture Intemporel : les cartes restent claires.
    const ambiance = shownAmbiance(stored.skin, stored.artisticUniverse, "light");
    expect(seen(look(<ContributionsPreparation language="fr" skinVariant={ambiance} features={ALL} onChange={() => {}} {...stored} />, scene))).toEqual([theme, expected]);
    cleanup();
    expect(seen(look(<ContributionsV1Section {...props.contributions} />, scene))).toEqual([theme, expected]);
    cleanup();
    for (const ownerPreview of [true, undefined]) {
      const placements = createPlacements(inlinePort);
      expect(
        seen(
          look(
            <PlacementsProvider value={placements}>
              <PublicContributionsProvider initial={PUBLIC} ownerPreview={ownerPreview}>
                <ContributionsV1Section {...props.contributions} />
              </PublicContributionsProvider>
            </PlacementsProvider>,
            scene,
          ),
        ),
      ).toEqual([theme, expected]);
      cleanup();
    }
    expect(props.video.composition?.id ?? null).toBe(expected);
    const video = render(<VideoHommageV1Section {...props.video} />).container;
    expect(video.innerHTML).not.toBe("");
    expect(video.querySelector("[data-composition]")?.getAttribute("data-composition") ?? null).toBe(expected);
  });

  it("changement d'univers ou de collection : le même aperçu, relu, prend le nouveau décor", async () => {
    screenIs(false);
    const at = async (stored: Parameters<typeof sectionsOf>[0]) => <ContributionsV1Section {...(await sectionsOf(stored)).contributions} />;
    const view = render(await at({ skin: "intemporel", artisticUniverse: "juif" }));
    const shown = () => view.container.querySelector("[data-contributions-scene]")?.getAttribute("data-composition") ?? null;
    expect(shown()).toBe("intemporel-juif");
    view.rerender(await at({ skin: "epure", artisticUniverse: "juif" }));
    expect(shown()).toBe("epure-juif");
    view.rerender(await at({ skin: "epure", artisticUniverse: "africain" }));
    expect(shown()).toBe("epure-africain");
    view.rerender(await at({ skin: "epure", artisticUniverse: null }));
    expect(shown()).toBeNull();
  });
});
