// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";

/** UX-H — the studio over a Builder screen. The six universes are the LOCAL
 * qualification's: none is open in the product. */
vi.mock("@/config/artistic-qualification", () => import("@/config/artistic-qualification.local"));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "font-mock", className: "" });
  return { Allura: font, Playfair_Display: font, Inter: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font };
});

const { StyleStudio } = await import("./StyleStudio");
const { useStyleStudio } = await import("./style-studio-context");
const { DraftRevisionProvider, useRevisionedDraftPersist } = await import("@/lib/builder/draft-revision");
const { PreviewOverlayContext } = await import("@/lib/builder/preview-overlay");
const { PreviewFlushRegistryContext } = await import("@/lib/builder/preview-flush-registry");
const { offeredArtisticIdentities } = await import("@/lib/memorial/artistic-choices");
type Port = import("./style-studio-context").StyleStudioPort;

const NEUTRAL = { focalX: 0.5, focalY: 0.5, zoom: 1 };
const HERO = {
  displayName: "Jeanne Morel", birth: { precision: "year", year: 1938 }, death: { precision: "year", year: 2026 },
  shortPhrase: "Toujours là", photo: { mediaId: "m", crop: NEUTRAL },
};
const STORED = { skin: "intemporel", artisticUniverse: null, skinVariant: "dark" } as const;
const ALL = offeredArtisticIdentities("intemporel", { ownerId: null }).map(({ id }) => id);

const flushAll = vi.fn();
const onChosen = vi.fn();
const transport = vi.fn(async (...[, revision]: [unknown, number]) => ({ status: "saved", updatedAt: "t", revision: revision + 1 }));
const overlay: { close: (() => void) | null } = { close: null };
let port: Port;

function Screen() {
  const studio = useStyleStudio();
  const [text, setText] = useState("");
  // A rubrique holds the whole content as it was when it opened.
  const save = useRevisionedDraftPersist(transport as never);
  return (
    <>
      <input aria-label="saisie" value={text} onChange={(event) => setText(event.target.value)} />
      <button onClick={() => void save!({ hero: HERO, text } as never)}>Enregistrer</button>
      {studio?.openMenu && <button onClick={studio.openMenu}>Mon style</button>}
      {studio?.offersUniverses && (
        <button onClick={() => studio.openGallery({ shown: "epure-universel", skinVariant: "dark", onChosen })}>Univers</button>
      )}
    </>
  );
}

function show(over: Partial<Port> = {}, screenId = "phrase") {
  port = {
    tributeKey: "t", offered: ALL, stored: STORED, menu: true,
    load: vi.fn(async () => ({ stored: STORED, revision: 3, hero: HERO as never, photoUrl: "blob:photo", crops: { intemporel: NEUTRAL, epure: null } })),
    confirm: vi.fn(async (_request, revision: number) => ({ status: "saved" as const, updatedAt: "t", revision: revision + 1 })),
    ...over,
  };
  const tree = (id: string) => (
    <PreviewFlushRegistryContext.Provider value={{ register: () => () => {}, flushAll } as never}>
      <PreviewOverlayContext.Provider value={{ opened: (close: () => void) => { overlay.close = close; return () => { overlay.close = null; }; } } as never}>
        <DraftRevisionProvider initialRevision={3} initialContent={{} as never}>
          <StyleStudio language="fr" port={port} screenId={id}><Screen /></StyleStudio>
        </DraftRevisionProvider>
      </PreviewOverlayContext.Provider>
    </PreviewFlushRegistryContext.Provider>
  );
  const view = render(tree(screenId));
  return { ...view, move: (id: string) => view.rerender(tree(id)) };
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const stage = () => document.querySelector("[data-style-stage]");
const tried = async (id: string) => waitFor(() => expect(stage()?.getAttribute("data-style-stage")).toBe(id));
/** What Next gives the browser for a Server Action that threw. */
const refusal = () => Object.assign(new Error("refused"), { digest: "1" });
const confirmed = () => vi.mocked(port.confirm).mock.calls.map(([request]) => request);

HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event("close")); };

beforeEach(() => { flushAll.mockReset().mockResolvedValue(undefined); onChosen.mockReset(); });
afterEach(cleanup);

describe("the gallery of universes", () => {
  it("shows the six universes in order, then two creations, then the family's own tribute in one touch each", async () => {
    show();
    click("Univers");
    const cards = [...document.querySelectorAll("[data-universe]")];
    expect(cards.map((card) => card.textContent)).toEqual(["Universel", "Chrétien", "Musulman", "Juif", "Indien", "Africain"]);
    for (const image of document.querySelectorAll("img")) expect(image.getAttribute("loading")).toBe("lazy");
    click("Musulman");
    expect([...document.querySelectorAll("[data-identity]")].map((card) => card.textContent)).toEqual(["Intemporel", "Épure"]);
    click("Épure");
    await tried("epure-musulman");
    expect(within(stage() as HTMLElement).getAllByText(/Jeanne Morel/).length).toBeGreaterThan(0);
    expect(stage()?.innerHTML).toContain("blob:photo");
    expect(screen.queryByRole("radio", { name: "Sombre" })).toBeNull();
    click("Découvrir l'autre création");
    await tried("intemporel-musulman");
    click("Tous les univers");
    expect(document.querySelectorAll("[data-universe]")).toHaveLength(6);
    expect(port.confirm).not.toHaveBeenCalled();
  });

  it("only exists where several universes are open", () => {
    show({ offered: ["intemporel-universel", "epure-universel"] });
    expect(screen.queryByRole("button", { name: "Univers" })).toBeNull();
    click("Mon style");
    expect(screen.queryByRole("radio", { name: "Universel" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Tous les univers" })).toBeNull();
    expect(screen.getByText("Style actuel : Intemporel · Sombre")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Épure" })).toBeTruthy();
  });

  it("the choice made from the reveal completes it, then goes on", async () => {
    show();
    click("Univers"); click("Juif"); click("Épure");
    await tried("epure-juif");
    click("Choisir cette création");
    await waitFor(() => expect(onChosen).toHaveBeenCalledOnce());
    // 13-B — Épure keeps the ambiance stored for Intemporel.
    expect(confirmed()).toEqual([{ expected: STORED, choice: { skin: "epure", artisticUniverse: "juif", skinVariant: "dark" }, crops: {}, completesReveal: true }]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("« Mon style »", () => {
  it("starts from what is stored, offers an ambiance only where the catalogue does, and cancels without a trace", async () => {
    show();
    fireEvent.change(screen.getByLabelText("saisie"), { target: { value: "en cours" } });
    screen.getByRole("button", { name: "Mon style" }).focus();
    click("Mon style");
    await waitFor(() => expect(port.load).toHaveBeenCalled());
    expect(screen.getByText("Style actuel : Universel · Intemporel · Sombre")).toBeTruthy();
    expect((screen.getByRole("radio", { name: "Sombre" }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "Épure" }));
    expect(screen.queryByRole("radio", { name: "Sombre" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Intemporel" }));
    fireEvent.click(screen.getByRole("radio", { name: "Indien" }));
    expect(screen.queryByRole("radio", { name: "Sombre" })).toBeNull();
    click("Annuler");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect((screen.getByLabelText("saisie") as HTMLInputElement).value).toBe("en cours");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Mon style" }));
    expect(port.confirm).not.toHaveBeenCalled();
  });

  it("saves what is typed before reading and before writing, and confirms once whatever the clicks", async () => {
    show();
    fireEvent.change(screen.getByLabelText("saisie"), { target: { value: "en cours" } });
    click("Mon style");
    fireEvent.click(screen.getByRole("radio", { name: "Épure" }));
    click("Voir l'aperçu personnalisé");
    await tried("epure-universel");
    const choose = screen.getByRole("button", { name: "Choisir cette création" });
    act(() => { choose.click(); choose.click(); });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(confirmed()).toHaveLength(1);
    expect(flushAll).toHaveBeenCalledTimes(2);
    expect((screen.getByLabelText("saisie") as HTMLInputElement).value).toBe("en cours");
    // Shown as stored at once, before the host has read it again.
    click("Mon style");
    expect(screen.getByText("Style actuel : Universel · Épure")).toBeTruthy();
  });

  it("the very same creation writes nothing", async () => {
    show();
    click("Mon style"); click("Voir l'aperçu personnalisé");
    await tried("intemporel-universel");
    click("Choisir cette création");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(port.confirm).not.toHaveBeenCalled();
  });

  it("Back and Escape go one view back, then leave the screen as it was", async () => {
    show();
    click("Mon style"); click("Tous les univers"); click("Africain");
    act(() => overlay.close!());
    expect(document.querySelectorAll("[data-universe]")).toHaveLength(6);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByText(/^Style actuel/)).toBeTruthy();
    act(() => overlay.close!());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(overlay.close).toBeNull();
  });

  it("is absent before the first reveal is confirmed", () => {
    show({ menu: false });
    expect(screen.queryByRole("button", { name: "Mon style" })).toBeNull();
  });
});

describe("the whole Hero, and « Agrandir »", () => {
  it("enlarges the tried creation in one touch and comes back to it, by the command, Escape or Back", async () => {
    show();
    fireEvent.change(screen.getByLabelText("saisie"), { target: { value: "en cours" } });
    click("Univers"); click("Juif"); click("Épure");
    await tried("epure-juif");
    expect(stage()?.querySelector("[data-hero-glance]")).not.toBeNull();
    const enlarged = () => document.querySelector<HTMLDialogElement>("[data-hero-enlarged]");
    const backToTrial = overlay.close;
    const ways = [
      () => fireEvent.click(within(enlarged()!).getByRole("button", { name: "Voir en entier" })),
      () => {
        // The studio leaves Escape to the browser, which closes the dialog above.
        fireEvent.keyDown(document, { key: "Escape" });
        expect(enlarged()).not.toBeNull();
        enlarged()!.close();
      },
      () => { expect(overlay.close).not.toBe(backToTrial); overlay.close!(); },
    ];
    for (const leave of ways) {
      click("Agrandir");
      expect(enlarged()!.open).toBe(true);
      expect(within(enlarged()!).getAllByText(/Jeanne Morel/).length).toBeGreaterThan(0);
      leave();
      await waitFor(() => expect(enlarged()).toBeNull());
      expect(stage()?.getAttribute("data-style-stage")).toBe("epure-juif");
    }
    expect(port.confirm).not.toHaveBeenCalled();
    expect(port.load).toHaveBeenCalledOnce();
    expect((screen.getByLabelText("saisie") as HTMLInputElement).value).toBe("en cours");
  });
});

describe("failures", () => {
  it("never presents a failed save as done, and the same choice can be tried again", async () => {
    show();
    vi.mocked(port.confirm).mockRejectedValueOnce(refusal());
    click("Mon style"); fireEvent.click(screen.getByRole("radio", { name: "Épure" })); click("Voir l'aperçu personnalisé");
    await tried("epure-universel");
    click("Choisir cette création");
    expect((await screen.findByRole("alert")).textContent).toContain("n'a pas pu être enregistré");
    click("Choisir cette création");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(confirmed()).toHaveLength(2);
  });

  it("without an answer, « not saved » is not said, even when nothing is stored yet; on this device it always is", async () => {
    for (const onDevice of [false, true]) {
      show({ onDevice, confirm: vi.fn().mockRejectedValueOnce(new Error("answer lost")) });
      click("Mon style"); fireEvent.click(screen.getByRole("radio", { name: "Épure" })); click("Voir l'aperçu personnalisé");
      await tried("epure-universel");
      click("Choisir cette création");
      expect((await screen.findByRole("alert")).getAttribute("data-style-problem")).toBe(onDevice ? "save" : "unsure");
      cleanup();
    }
  });

  it("an unanswered confirmation is never called a failure while something may be stored", async () => {
    show();
    vi.mocked(port.confirm).mockRejectedValueOnce(refusal());
    click("Mon style"); fireEvent.click(screen.getByRole("radio", { name: "Épure" })); click("Voir l'aperçu personnalisé");
    await tried("epure-universel");
    const asStored = { hero: HERO as never, photoUrl: "blob:photo", crops: { intemporel: NEUTRAL, epure: null }, release: vi.fn() };
    // The server failed on its way back: it was written.
    vi.mocked(port.load).mockResolvedValueOnce({ ...asStored, stored: { ...STORED, skin: "epure" }, revision: 4 });
    click("Choisir cette création");
    expect((await screen.findByRole("alert")).textContent).toContain("pas pu confirmer");
    expect(asStored.release).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Découvrir l'autre création" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Tous les univers" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Choisir cette création" })).toBeNull();
    // Still unreadable: still unsaid.
    vi.mocked(port.load).mockRejectedValueOnce(new Error("offline"));
    click("Vérifier l'enregistrement");
    await waitFor(() => expect(port.load).toHaveBeenCalledTimes(3));
    expect((await screen.findByRole("alert")).textContent).toContain("pas pu confirmer");
    // Read, and nothing was written: only now is it a failure, and it can be tried again.
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Vérifier l'enregistrement" }).disabled).toBe(false));
    click("Vérifier l'enregistrement");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("n'a pas pu être enregistré"));
    click("Choisir cette création");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("a content written without an answer is not called a failure either", async () => {
    show();
    vi.mocked(port.confirm).mockRejectedValueOnce(refusal());
    click("Mon style"); fireEvent.click(screen.getByRole("radio", { name: "Épure" })); click("Voir l'aperçu personnalisé");
    await tried("epure-universel");
    vi.mocked(port.load).mockResolvedValueOnce({ stored: STORED, revision: 4, hero: HERO as never, photoUrl: "b", crops: { intemporel: NEUTRAL, epure: null } });
    click("Choisir cette création");
    expect((await screen.findByRole("alert")).textContent).toContain("pas pu confirmer");
  });

  it("a text that cannot be saved stops the confirmation", async () => {
    show();
    click("Mon style"); fireEvent.click(screen.getByRole("radio", { name: "Épure" })); click("Voir l'aperçu personnalisé");
    await tried("epure-universel");
    flushAll.mockRejectedValueOnce(new Error("offline"));
    click("Choisir cette création");
    await screen.findByRole("alert");
    expect(port.confirm).not.toHaveBeenCalled();
  });

  it("a style changed elsewhere: the stored one is reloaded, and later saves still work", async () => {
    show();
    vi.mocked(port.confirm).mockResolvedValueOnce({ status: "conflict", on: "identity" });
    click("Mon style"); fireEvent.click(screen.getByRole("radio", { name: "Épure" })); click("Voir l'aperçu personnalisé");
    await tried("epure-universel");
    click("Choisir cette création");
    await screen.findByRole("alert");
    expect(screen.queryByRole("button", { name: "Choisir cette création" })).toBeNull();
    vi.mocked(port.load).mockResolvedValueOnce({
      stored: { skin: "intemporel", artisticUniverse: "juif", skinVariant: "light" }, revision: 3, hero: HERO as never, photoUrl: "blob:2", crops: { intemporel: NEUTRAL, epure: null },
    });
    click("Recharger l'état enregistré");
    await tried("intemporel-juif");
    click("Découvrir l'autre création"); click("Choisir cette création");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(confirmed()[1].expected).toEqual({ skin: "intemporel", artisticUniverse: "juif", skinVariant: "light" });
  });

  it("a content changed elsewhere: the Builder's own conflict notice", async () => {
    show();
    vi.mocked(port.confirm).mockResolvedValueOnce({ status: "conflict", on: "draft" });
    click("Mon style"); fireEvent.click(screen.getByRole("radio", { name: "Épure" })); click("Voir l'aperçu personnalisé");
    await tried("epure-universel");
    click("Choisir cette création");
    await waitFor(() => expect(document.querySelector("#draft-conflict-title")).not.toBeNull());
  });

  it("a tribute that cannot be read is said, and read again on request", async () => {
    show();
    vi.mocked(port.load).mockResolvedValueOnce(null);
    click("Mon style"); click("Voir l'aperçu personnalisé");
    await screen.findByRole("alert");
    click("Réessayer");
    await tried("intemporel-universel");
  });
});

describe("the photo", () => {
  it("an adjustment stays in the trial until it is confirmed with the creation", async () => {
    show();
    click("Mon style"); click("Voir l'aperçu personnalisé");
    await tried("intemporel-universel");
    click("Ajuster la photo");
    fireEvent.change(screen.getByRole("slider"), { target: { value: "1.8" } });
    click("Voir le résultat");
    await tried("intemporel-universel");
    expect(port.confirm).not.toHaveBeenCalled();
    click("Choisir cette création");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(confirmed()[0]).toMatchObject({ choice: STORED, crops: { intemporel: { zoom: 1.8 } }, completesReveal: false });
    // The rubrique underneath still holds the previous framing: it never puts it back.
    click("Enregistrer");
    await waitFor(() => expect(transport).toHaveBeenCalledOnce());
    expect(transport.mock.calls[0]).toMatchObject([{ hero: { photo: { crop: { zoom: 1.8 } } } }, 4]);
  });

  it("cancelled, it is forgotten; and what the reading held on the device is released", async () => {
    const release = vi.fn();
    show({ load: async () => ({ stored: STORED, revision: 3, hero: HERO as never, photoUrl: "blob:p", crops: { intemporel: NEUTRAL, epure: null }, release }) });
    click("Mon style"); click("Voir l'aperçu personnalisé");
    await tried("intemporel-universel");
    click("Ajuster la photo");
    fireEvent.change(screen.getByRole("slider"), { target: { value: "1.8" } });
    click("Voir le résultat");
    click("Fermer sans modifier");
    expect(release).toHaveBeenCalledOnce();
    click("Mon style"); click("Voir l'aperçu personnalisé");
    await tried("intemporel-universel");
    click("Choisir cette création");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(port.confirm).not.toHaveBeenCalled();
  });

  it.each(["photo", "crop"])("is not adjusted twice at once over the « %s » screen", async (id) => {
    show({}, `x/${id}`);
    click("Mon style"); click("Voir l'aperçu personnalisé");
    await tried("intemporel-universel");
    expect(screen.queryByRole("button", { name: "Ajuster la photo" })).toBeNull();
  });
});

it("another screen underneath closes the studio", async () => {
  const view = show();
  click("Mon style");
  view.move("gallery");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
