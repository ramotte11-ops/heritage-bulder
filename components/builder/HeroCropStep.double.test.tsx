// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DraftRevisionProvider } from "@/lib/builder/draft-revision";
import { BuilderStepCompletionProvider } from "@/components/builder/journey/journey-context";
import { DraftConflictNotice } from "@/components/builder/DraftConflictNotice";
import type { LocalPhotoSnapshot } from "@/lib/media/local-photo";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
}));

const { getBrowserSupabaseClient } = vi.hoisted(() => ({ getBrowserSupabaseClient: vi.fn() }));
vi.mock("@/lib/supabase/browser-client", () => ({ getBrowserSupabaseClient }));

const { preparePhotoForUpload } = vi.hoisted(() => ({
  preparePhotoForUpload: vi.fn(async () => ({
    ok: true as const,
    file: new File([new Uint8Array([1, 2, 3])], "photo.webp", { type: "image/webp" }),
    report: {
      purpose: "hero",
      inputBytes: 100,
      inputWidth: 3000,
      inputHeight: 2000,
      outputBytes: 3,
      width: 1800,
      height: 1200,
      type: "image/webp",
      quality: 0.9,
      attempts: 1,
      targetMet: true,
      heavierThanInput: false,
      durationMs: 1,
    },
  })),
}));
vi.mock("@/lib/media/photo-preparation", () => ({ preparePhotoForUpload }));

const { HeroCropStep } = await import("@/components/builder/HeroCropStep");

const CONTENT = {
  hero: { displayName: "Jeanne", birth: null, death: null, shortPhrase: null, photo: null },
  guidedFlow: { T04: { status: "skipped" }, A00: { status: "completed", answer: "no" }, T05: { status: "skipped" } },
} as never;

function localPhoto(localId = "local-hero", crop: LocalPhotoSnapshot["crop"] = null): LocalPhotoSnapshot {
  return {
    localId,
    blob: new Blob([new Uint8Array([4, 5, 6])], { type: "image/webp" }),
    mimeType: "image/webp",
    width: 1800,
    height: 1200,
    crop,
  };
}

function hosted(ui: React.ReactNode, revision: number, done = vi.fn()) {
  return {
    done,
    view: render(
      <DraftRevisionProvider initialRevision={revision} initialContent={CONTENT}>
        <DraftConflictNotice language="fr" />
        <BuilderStepCompletionProvider finishStep={done}>{ui}</BuilderStepCompletionProvider>
      </DraftRevisionProvider>,
    ),
  };
}

let urlSequence = 0;
const revokeObjectURL = vi.fn();

beforeEach(() => {
  urlSequence = 0;
  revokeObjectURL.mockClear();
  getBrowserSupabaseClient.mockClear();
  preparePhotoForUpload.mockClear();
  vi.stubGlobal("fetch", vi.fn());
  vi.stubGlobal("URL", {
    ...URL,
    createObjectURL: vi.fn(() => `blob:guest-${++urlSequence}`),
    revokeObjectURL,
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** 13-L2 — double cadrage (T07) : deux outils indépendants, aucun aperçu du Hero. */

const EPURE_DEFAULT = { focalX: 0.5, focalY: 0, zoom: 1 };
const NEUTRAL = { focalX: 0.5, focalY: 0.5, zoom: 1 };

function ports(photo = localPhoto()) {
  const saveCrop = vi.fn(async () => ({ status: "saved" as const, updatedAt: "2026-10-26T10:02:00.000Z", revision: 3 }));
  const completeCrop = vi.fn(async () => ({ status: "saved" as const, updatedAt: "2026-10-26T10:03:00.000Z", revision: 4 }));
  return { saveCrop, completeCrop, localMedia: { photo, saveCrop, completeCrop, reopenPhoto: vi.fn() } };
}

describe("HeroCropStep — double cadrage 13-L2", () => {
  it("sans collections ou avec Intemporel seule : l'outil historique, aucun onglet", () => {
    const { localMedia } = ports();
    hosted(<HeroCropStep mode="local" language="fr" content={CONTENT} collections={["intemporel"]} localMedia={localMedia} />, 2);
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.getAllByRole("slider")).toHaveLength(1);
    expect(screen.getByRole("slider").getAttribute("min")).toBe("1");
    expect(screen.queryByText("Visible sur téléphone uniquement")).toBeNull();
  });

  it("deux collections : deux onglets, deux outils indépendants, bande Desktop Épure", () => {
    const { localMedia } = ports();
    hosted(<HeroCropStep mode="local" language="fr" content={CONTENT} collections={["intemporel", "epure"]} localMedia={localMedia} />, 2);
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual(["Intemporel", "Épure"]);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    const panels = screen.getAllByRole("tabpanel", { hidden: true });
    expect(panels.map((panel) => panel.getAttribute("data-active"))).toEqual(["true", "false"]);
    fireEvent.click(tabs[1]);
    expect(screen.getAllByRole("tabpanel", { hidden: true }).map((panel) => panel.getAttribute("data-active"))).toEqual(["false", "true"]);
    const sliders = screen.getAllByRole("slider", { hidden: true });
    expect(sliders).toHaveLength(2);
    // Intemporel : plancher historique tant que la marge Polaroid n'est pas rendue ; Épure : 0,86 (photo 3:2).
    expect(Number(sliders[0].getAttribute("min"))).toBe(1);
    expect(Number(sliders[1].getAttribute("min"))).toBeCloseTo(0.86, 9);
    expect(screen.getByText("Visible sur téléphone uniquement")).toBeTruthy();
    expect(screen.getByText(/deux cadrages/)).toBeTruthy();
  });

  it("aucun aperçu du Hero pendant le cadrage : ni nom, ni Hero, ni ambiance", () => {
    const { localMedia } = ports();
    const { view } = hosted(<HeroCropStep mode="local" language="fr" content={CONTENT} collections={["intemporel", "epure"]} localMedia={localMedia} />, 2);
    expect(screen.queryByText("Jeanne")).toBeNull();
    // Seule la photo elle-même est montrée, deux fois (une par outil).
    expect([...view.container.querySelectorAll("img")].map((img) => img.getAttribute("alt"))).toEqual([expect.any(String), expect.any(String)]);
    expect(view.container.querySelector("picture, foreignObject")).toBeNull();
    expect(screen.queryByText(/Claire|Sombre/)).toBeNull();
  });

  it("le cadrage Épure est autosauvegardé sans toucher au cadrage Intemporel", async () => {
    vi.useFakeTimers();
    const { localMedia, saveCrop } = ports();
    hosted(<HeroCropStep mode="local" language="fr" content={CONTENT} collections={["intemporel", "epure"]} localMedia={localMedia} />, 2);
    fireEvent.change(screen.getAllByRole("slider", { hidden: true })[1], { target: { value: "0.9" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(saveCrop).toHaveBeenCalledWith(NEUTRAL, 2, { epure: { focalX: 0.5, focalY: 0, zoom: 0.9 } });
  });

  it("Continuer sans rien toucher enregistre les deux prépositionnements", async () => {
    const { localMedia, completeCrop } = ports();
    const { done } = hosted(<HeroCropStep mode="local" language="fr" content={CONTENT} collections={["intemporel", "epure"]} localMedia={localMedia} />, 2);
    fireEvent.click(screen.getByRole("button", { name: /continuer/i }));
    await waitFor(() => expect(done).toHaveBeenCalledOnce());
    expect(completeCrop).toHaveBeenCalledWith(NEUTRAL, 2, { epure: EPURE_DEFAULT });
  });

  it("reprise : les deux cadrages mémorisés sont relus", () => {
    const photo = { ...localPhoto("local-hero", { focalX: 0.3, focalY: 0.5, zoom: 1.4 }), cropsBySkin: { epure: { focalX: 0.5, focalY: 0, zoom: 0.95 } } };
    const { localMedia } = ports(photo);
    hosted(<HeroCropStep mode="local" language="fr" content={CONTENT} collections={["intemporel", "epure"]} localMedia={localMedia} />, 2);
    const sliders = screen.getAllByRole("slider", { hidden: true }) as HTMLInputElement[];
    expect(Number(sliders[0].value)).toBeCloseTo(1.4, 9);
    expect(Number(sliders[1].value)).toBeCloseTo(0.95, 9);
  });

  it("réinitialiser Épure revient à son prépositionnement (haut de la photo)", async () => {
    vi.useFakeTimers();
    const photo = { ...localPhoto("local-hero", NEUTRAL), cropsBySkin: { epure: { focalX: 0.2, focalY: 0, zoom: 1.5 } } };
    const { localMedia, saveCrop } = ports(photo);
    hosted(<HeroCropStep mode="local" language="fr" content={CONTENT} collections={["intemporel", "epure"]} localMedia={localMedia} />, 2);
    fireEvent.click(screen.getAllByRole("button", { name: "Réinitialiser", hidden: true })[1]);
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(saveCrop).toHaveBeenLastCalledWith(NEUTRAL, 2, { epure: EPURE_DEFAULT });
  });

  it("outil simple : un cadrage Épure déjà mémorisé n'est jamais renvoyé ni effacé", async () => {
    const photo = { ...localPhoto("local-hero", NEUTRAL), cropsBySkin: { epure: { focalX: 0.5, focalY: 0, zoom: 0.9 } } };
    const { localMedia, completeCrop } = ports(photo);
    const { done } = hosted(<HeroCropStep mode="local" language="fr" content={CONTENT} localMedia={localMedia} />, 2);
    fireEvent.click(screen.getByRole("button", { name: /continuer/i }));
    await waitFor(() => expect(done).toHaveBeenCalledOnce());
    expect(completeCrop).toHaveBeenCalledWith(NEUTRAL, 2);
  });
});
