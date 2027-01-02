// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { translate, translateWith } from "@/lib/i18n/translate";
import type { MemorialContent } from "@/types/memorial";

/** 07-MUSIQUE — l'écran A17, du fichier choisi à la chanson gardée. */
const { useRouter } = vi.hoisted(() => ({ useRouter: vi.fn(() => ({ refresh: vi.fn() })) }));
vi.mock("next/navigation", () => ({ useRouter }));
vi.mock("next/font/google", () => ({
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
}));

const { MusicStep } = await import("./MusicStep");
const { SongPreparationError } = await import("@/lib/memorial/music/prepare-song");
const { spokenSongDuration } = await import("@/lib/memorial/music/song-rules");
const { RIGHTS_DECLARATION_TEXTS } = await import("@/lib/memorial/music/rights-declaration");

const SONG = "0b8f3c1e-5a4d-4c2b-9e7f-112233445566";
const NEXT = "1c8f3c1e-5a4d-4c2b-9e7f-112233445566";
const FLOW = { A16: { status: "skipped" } };
const DRAFT = { hero: { displayName: "Élise Martin" }, guidedFlow: FLOW } as unknown as MemorialContent;
const WITH_SONG = { ...DRAFT, music: { trackId: SONG } } as unknown as MemorialContent;
const KEPT = { id: SONG, title: "Notre valse", durationMs: 150_000, usable: true, withdrawn: false };
const t = (key: Parameters<typeof translate>[1]) => translate("fr", key);

let persist: ReturnType<typeof vi.fn>;
let transfer: { listenUrl: string; upload: ReturnType<typeof vi.fn>; tidy: ReturnType<typeof vi.fn> };
let prepare: ReturnType<typeof vi.fn>;
const saved = () => (persist.mock.lastCall as [{ music?: unknown; guidedFlow: Record<string, unknown> }])[0];

beforeEach(() => {
  persist = vi.fn(async () => ({ ok: true, revision: 1 }));
  transfer = { listenUrl: "/builder/m/musique", upload: vi.fn(async () => ({ status: "saved", id: NEXT, title: "Notre chanson", durationMs: 180_000 })), tidy: vi.fn(async () => {}) };
  prepare = vi.fn(async (_file: File, { onProgress }: { onProgress: (n: number) => void }) => {
    onProgress(0.5);
    return { mp3: new Blob(["mp3"]), durationMs: 180_000, truncated: true };
  });
  vi.stubGlobal("URL", Object.assign(globalThis.URL, { createObjectURL: vi.fn(() => "blob:candidate"), revokeObjectURL: vi.fn() }));
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});
afterEach(cleanup);

function show(props: object = {}, content: MemorialContent = DRAFT) {
  return render(<MusicStep language="fr" content={content} persist={persist as never} transfer={transfer as never} prepare={prepare as never} {...props} />);
}
const file = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;
const choose = (name = "Notre chanson.mp3") => fireEvent.change(file(), { target: { files: [new File(["x"], name)] } });
const problem = () => document.querySelector("[data-music-problem]")?.getAttribute("data-music-problem");
const box = () => screen.getByRole<HTMLInputElement>("checkbox");
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("choisir, écouter, confirmer", () => {
  it("rien n'est envoyé ni écrit avant la confirmation, et la case n'est jamais cochée d'avance", async () => {
    show();
    expect(screen.getByText(t("musicStep.subtitle"))).toBeTruthy();
    choose();
    const candidate = await screen.findByRole("region", { name: t("musicStep.candidate") });
    // À l'arrivée de la chanson, le focus va à la rubrique, juste après l'affichage. Sur une machine chargée,
    // un clic parti avant lui le verrait ensuite quitter la case : on attend son arrivée, jamais un délai.
    await waitFor(() => expect(document.activeElement).toBe(candidate));
    expect(screen.getByRole("heading", { name: "Notre chanson" })).toBeTruthy();
    expect(screen.getByText(translateWith("fr", "musicStep.duration", { duration: spokenSongDuration(180_000) }))).toBeTruthy();
    expect(screen.getByText(t("musicStep.truncated"))).toBeTruthy();
    expect(document.querySelector("audio")?.getAttribute("src")).toBe("blob:candidate");
    expect(box().checked).toBe(false);
    expect(screen.getByText(RIGHTS_DECLARATION_TEXTS["2027-01"].fr)).toBeTruthy();
    expect(transfer.upload).not.toHaveBeenCalled();
    expect(persist).not.toHaveBeenCalled();
    // Une chanson en attente ne se quitte pas par « Continuer ».
    expect(screen.queryByRole("button", { name: t("common.continue") })).toBeNull();

    press(t("musicStep.confirm"));
    expect(problem()).toBe("declaration");
    await waitFor(() => expect(document.activeElement).toBe(box()));
    expect(transfer.upload).not.toHaveBeenCalled();
  });

  it("confirmée : envoyée avec la version acceptée, puis seule sa référence entre au brouillon", async () => {
    show();
    choose();
    await screen.findByRole("region", { name: t("musicStep.candidate") });
    fireEvent.click(box());
    press(t("musicStep.confirm"));
    await screen.findByText(t("musicStep.saved"));
    expect(transfer.upload).toHaveBeenCalledWith({ mp3: expect.any(Blob), fileName: "Notre chanson.mp3", declaration: "2027-01", language: "fr" });
    expect(saved().music).toEqual({ trackId: NEXT });
    expect(saved().guidedFlow).toEqual(FLOW);
    expect(transfer.tidy).toHaveBeenCalledTimes(1);
    expect(document.querySelector("audio")?.getAttribute("src")).toBe("/builder/m/musique");
    await waitFor(() => expect(document.activeElement).toBe(document.querySelector("[data-music-song]")));
    press(t("common.continue"));
    await waitFor(() => expect(persist).toHaveBeenCalledTimes(2));
    expect(saved()).toMatchObject({ music: { trackId: NEXT }, guidedFlow: { A17: { status: "completed" } } });
  });

  it("un brouillon non enregistré ne renvoie pas le fichier : la confirmation reprend où elle s'est arrêtée", async () => {
    persist.mockRejectedValueOnce(new Error("offline"));
    show();
    choose();
    await screen.findByRole("region", { name: t("musicStep.candidate") });
    fireEvent.click(box());
    press(t("musicStep.confirm"));
    await waitFor(() => expect(problem()).toBe("saveFailed"));
    press(t("musicStep.confirm"));
    await screen.findByText(t("musicStep.saved"));
    expect(transfer.upload).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["empty"], ["too_large"], ["not_audio"], ["protected"], ["unsupported"], ["too_long_to_read"], ["too_short"], ["silent"], ["failed"],
  ] as const)("dit pourquoi un fichier ne convient pas : %s", async (reason) => {
    prepare.mockRejectedValueOnce(new SongPreparationError(reason));
    show();
    choose();
    await waitFor(() => expect(problem()).toBe(reason));
    expect(screen.getByRole("alert").textContent).toBe(t(`musicStep.problem.${reason}`));
    expect(transfer.upload).not.toHaveBeenCalled();
    // On peut aussitôt choisir un autre fichier.
    expect(file().disabled).toBe(false);
  });

  it.each([
    [{ status: "refused", reason: "withdrawn" }, "refusedWithdrawn"], [{ status: "refused", reason: "too_many" }, "refusedTooMany"],
    [{ status: "refused", reason: "not_song" }, "failed"], [{ status: "failed" }, "saveFailed"],
  ])("un refus du serveur n'écrit rien : %j", async (answer, shown) => {
    transfer.upload.mockResolvedValue(answer);
    show();
    choose();
    await screen.findByRole("region", { name: t("musicStep.candidate") });
    fireEvent.click(box());
    press(t("musicStep.confirm"));
    await waitFor(() => expect(problem()).toBe(shown));
    expect(persist).not.toHaveBeenCalled();
  });

  it("la préparation s'annule ; un choix abandonné ne laisse rien", async () => {
    let signal: AbortSignal | undefined;
    prepare.mockImplementationOnce((_f: File, options: { signal: AbortSignal }) => new Promise((_, reject) => {
      signal = options.signal;
      signal.addEventListener("abort", () => reject(new Error("aborted")));
    }));
    show();
    choose();
    press(t("musicStep.cancel"));
    expect(signal?.aborted).toBe(true);
    await waitFor(() => expect(file()).toBeTruthy());
    expect(problem()).toBeUndefined();
    choose();
    await screen.findByRole("region", { name: t("musicStep.candidate") });
    press(t("musicStep.discard"));
    await waitFor(() => expect(document.activeElement).toBe(file()));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:candidate");
    expect(persist).not.toHaveBeenCalled();
  });
});

describe("retrouver, remplacer, supprimer, passer", () => {
  it("retrouve la chanson gardée ; remplacer redemande la déclaration", async () => {
    show({ song: KEPT, published: true }, WITH_SONG);
    expect(screen.getByRole("heading", { name: "Notre valse" })).toBeTruthy();
    expect(screen.getByText(translateWith("fr", "musicStep.duration", { duration: spokenSongDuration(150_000) }))).toBeTruthy();
    expect(screen.getByText(t("musicStep.publishedNote"))).toBeTruthy();
    choose();
    await screen.findByRole("region", { name: t("musicStep.candidate") });
    expect(screen.getByText(t("musicStep.replaceNote"))).toBeTruthy();
    expect(box().checked).toBe(false);
    fireEvent.click(box());
    press(t("musicStep.confirm"));
    await screen.findByText(t("musicStep.saved"));
    expect(saved().music).toEqual({ trackId: NEXT });
  });

  it("supprime après une seule question, sans autre condition", async () => {
    show({ song: KEPT }, WITH_SONG);
    press(t("musicStep.remove"));
    expect(persist).not.toHaveBeenCalled();
    press(t("musicStep.removeNo"));
    expect(screen.queryByRole("group", { name: t("musicStep.removeConfirm") })).toBeNull();
    press(t("musicStep.remove"));
    press(t("musicStep.removeYes"));
    await screen.findByText(t("musicStep.removed"));
    expect(saved()).not.toHaveProperty("music");
    expect(transfer.tidy).toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(file()));
  });

  it("une chanson retirée, une suspension ou une lecture en panne se disent, et se suppriment toujours", () => {
    const { rerender } = show({ song: { ...KEPT, usable: false, withdrawn: true }, suspended: true }, WITH_SONG);
    expect(screen.getByText(t("musicStep.withdrawn"))).toBeTruthy();
    expect(screen.getByText(t("musicStep.suspended"))).toBeTruthy();
    expect(document.querySelector("audio")).toBeNull();
    expect(screen.getByRole("button", { name: t("musicStep.remove") })).toBeTruthy();
    rerender(<MusicStep key="2" language="fr" content={WITH_SONG} persist={persist as never} transfer={transfer as never} song="unreachable" />);
    expect(screen.getByText(t("musicStep.unreachable"))).toBeTruthy();
    expect(screen.getByRole("button", { name: t("musicStep.remove") })).toBeTruthy();
  });

  it("se passe sans effet : l'étape seule est notée", async () => {
    show();
    press(t("musicStep.skip"));
    await waitFor(() => expect(persist).toHaveBeenCalledTimes(1));
    expect(saved()).toEqual({ ...DRAFT, guidedFlow: { ...FLOW, A17: { status: "skipped" } } });
  });

  it("invité : aucune importation, l'étape est remise à plus tard", async () => {
    show({ transfer: undefined, address: undefined });
    expect(file()).toBeNull();
    expect(screen.getByText(t("musicStep.guest"))).toBeTruthy();
    press(t("common.continue"));
    await waitFor(() => expect(persist).toHaveBeenCalledTimes(1));
    expect(saved().guidedFlow.A17).toEqual({ status: "skipped", answer: "later" });
  });

  it.each(["en", "es"] as const)("se lit entièrement en %s", (language) => {
    show({ language });
    expect(screen.getByRole("heading", { name: translate(language, "musicStep.title") })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/musicStep\./);
  });
});

describe("réécouter la chanson gardée", () => {
  it("un échec est repris une fois sans rien dire, puis expliqué ; un nouvel appui recommence", async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async () => { throw new DOMException("", "NotSupportedError"); });
    const load = vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    show({ song: KEPT }, WITH_SONG);
    const audio = document.querySelector("audio")!;
    press(t("musicStep.listen"));
    expect(play).toHaveBeenCalledTimes(1);
    load.mockClear(); // jsdom charge aussi l'élément à sa création
    fireEvent.error(audio);
    // Jamais pendant l'événement d'erreur : un peu après.
    expect(load).not.toHaveBeenCalled();
    await waitFor(() => expect([play.mock.calls.length, load.mock.calls.length]).toEqual([2, 1]));
    expect(screen.queryByText(t("musicStep.listenError"))).toBeNull();
    fireEvent.error(audio);
    expect(play).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("alert").textContent).toBe(t("musicStep.listenError"));
    press(t("musicStep.listen"));
    expect(play).toHaveBeenCalledTimes(3);
    expect(screen.queryByText(t("musicStep.listenError"))).toBeNull();
  });
});
