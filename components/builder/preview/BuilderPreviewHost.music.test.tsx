// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { AssembledMemorial } from "@/lib/memorial/assembly/assemble-memorial";

/**
 * 07-MUSIQUE-C (COR-MUS-01) — la chanson dans la prévisualisation privée : le
 * lecteur du visiteur, sur l'adresse privée de la famille, seulement quand le
 * serveur vient de confirmer la chanson de CE brouillon. Le lecteur lui-même
 * est éprouvé dans components/memorial/music, et le parcours réel dans
 * scripts/local-e2e/musique.
 */
const { MemorialMusic } = vi.hoisted(() => ({ MemorialMusic: vi.fn(() => null) }));
vi.mock("@/components/memorial/music/MemorialMusic", () => ({ MemorialMusic }));
vi.mock("@/components/memorial/assembly/MemorialAssembly", () => ({ MemorialAssembly: () => <div data-tribute="" /> }));
vi.mock("./PreviewPublicationPanel", () => ({ PreviewPublicationPanel: () => null }));
vi.mock("@/lib/memorial/publication-recap", () => ({ describePublicationRecap: () => null }));
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "", className: "" });
  return { Allura: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font, Playfair_Display: font, Inter: font };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }));

const { BuilderPreviewHost } = await import("./BuilderPreviewHost");
const { BuilderScreen } = await import("@/components/builder/BuilderScreen");

const ADDRESS = "/builder/m-1/musique";
const assembled = { status: "assembled", skin: "intemporel", skinVariant: "dark", language: "fr", artisticIdentity: "intemporel-juif", sections: [] } as unknown as AssembledMemorial;
const pause = vi.fn();

beforeEach(() => {
  MemorialMusic.mockClear();
  pause.mockClear();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  Object.defineProperty(HTMLMediaElement.prototype, "pause", { configurable: true, value: pause });
});
afterEach(cleanup);

async function openPreview(music: "published" | "reserved" | undefined, host: { songAddress?: string } = { songAddress: ADDRESS }) {
  const loadPreview = vi.fn(async () => ({ status: "ready" as const, assembled, publication: { ...(music === undefined ? {} : { music }) } as never }));
  const view = render(
    <BuilderPreviewHost available language="fr" loadPreview={loadPreview} {...host}>
      <BuilderScreen progress={0.5}>
        <h1>La chanson de sa vie</h1>
        <audio src={ADDRESS} />
      </BuilderScreen>
    </BuilderPreviewHost>,
  );
  expect(MemorialMusic).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Voir l'aperçu" })); });
  expect(view.container.querySelector("[data-tribute]")).not.toBeNull();
  return view;
}

describe("BuilderPreviewHost — la chanson de sa vie", () => {
  it.each(["published", "reserved"] as const)("joue pour la famille, hommage complet ou gratuit : %s", async (music) => {
    await openPreview(music);
    expect(MemorialMusic).toHaveBeenCalled();
    expect(MemorialMusic.mock.calls.at(-1)).toEqual([
      { src: ADDRESS, language: "fr", skinVariant: "dark", identity: "intemporel-juif", below: expect.any(Number) },
      undefined,
    ]);
    // L'écran caché se tait : jamais deux chansons à la fois.
    expect(pause).toHaveBeenCalled();
  });

  it("finit comme l'hommage publié, après la dernière rubrique : la signature, sans rien à signaler", async () => {
    const { container } = await openPreview("published");
    const ending = container.querySelector("[data-tribute] ~ [data-memorial-ending]");
    expect(ending?.textContent).toBe("HERITAGEHommage");
    expect(ending?.closest("[data-heritage-tribute]")).not.toBeNull();
  });

  it("aucune chanson confirmée par le serveur (absente, retirée ou suspendue) : aucune commande", async () => {
    await openPreview(undefined);
    expect(MemorialMusic).not.toHaveBeenCalled();
  });

  it("un atelier sans adresse privée (invité) n'écoute rien", async () => {
    await openPreview("published", {});
    expect(MemorialMusic).not.toHaveBeenCalled();
  });
});
