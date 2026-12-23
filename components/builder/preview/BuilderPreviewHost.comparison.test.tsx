// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { assembleMemorial } from "@/lib/memorial/assembly/assemble-memorial";
import { fullAnnouncement, recordingResolver } from "@/lib/memorial/assembly/test-fixtures";

/**
 * 13-L2-E — the private Preview's comparison: the other collection's
 * assembly in place of the family's own, local state only, nothing saved.
 * The comparison loader is a test double (its server side is covered by
 * app/builder/[memorialId]/comparison-actions.test.ts); the « other »
 * assembly here is Intemporel Sombre, only so that the swap is visible.
 */

vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
}));
const { useRouter } = vi.hoisted(() => ({ useRouter: vi.fn(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() })) }));
vi.mock("next/navigation", () => ({ useRouter }));
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

const { BuilderPreviewHost } = await import("./BuilderPreviewHost");
const { BuilderScreen } = await import("@/components/builder/BuilderScreen");

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
afterEach(cleanup);

async function assembled(skinVariant: "light" | "dark") {
  return assembleMemorial(
    { skin: "intemporel", skinVariant, language: "fr", content: fullAnnouncement() },
    { resolveMedia: recordingResolver().resolve },
  );
}

function variantsShown(container: HTMLElement) {
  const preview = container.querySelector("[data-memorial-preview]");
  return new Set(
    Array.from(preview?.querySelectorAll("[data-heritage-skin-variant]") ?? []).map((node) =>
      node.getAttribute("data-heritage-skin-variant"),
    ),
  );
}

async function renderOpen(comparison: { load: () => Promise<unknown> } | null) {
  const loadPreview = vi.fn(async () => ({ status: "ready" as const, assembled: await assembled("light") }));
  const view = render(
    <BuilderPreviewHost available language="fr" loadPreview={loadPreview} comparisons={(comparison === null ? [] : [{ collection: "epure", ...comparison }]) as never}>
      <BuilderScreen progress={0.5}>
        <h1>Écran courant</h1>
      </BuilderScreen>
    </BuilderPreviewHost>,
  );
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Voir l'aperçu" }));
  });
  return { ...view, loadPreview };
}

describe("BuilderPreviewHost — 13-L2-E comparison", () => {
  it("is not offered without a comparison (a single collection)", async () => {
    await renderOpen(null);
    expect(screen.queryByRole("button", { name: "Voir avec l'autre collection" })).toBeNull();
  });

  it("shows the other collection in place, with the private notice, then comes back — the Preview never reloaded", async () => {
    const load = vi.fn(async () => ({ status: "ready" as const, assembled: await assembled("dark") }));
    const { container, loadPreview } = await renderOpen({ load });
    expect(variantsShown(container).has("dark")).toBe(false);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Voir avec l'autre collection" }));
    });
    expect(load).toHaveBeenCalledOnce();
    expect(screen.getByRole("status").textContent).toBe("Comparaison privée : rien n'est enregistré ni publié.");
    expect(variantsShown(container).has("dark")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Revenir à ma collection" }));
    expect(container.querySelector("[data-preview-comparison]")).toBeNull();
    expect(variantsShown(container).has("dark")).toBe(false);
    expect(loadPreview).toHaveBeenCalledOnce();
  });

  it("13-L6 R12 — « Voir avec l'autre collection » shows « Un instant… » at once, disabled until the comparison really ends", async () => {
    let finish: (value: unknown) => void = () => {};
    const load = vi.fn(() => new Promise((resolve) => (finish = resolve)));
    await renderOpen({ load });
    const button = screen.getByRole("button", { name: "Voir avec l'autre collection" });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(button.textContent).toBe("Un instant…");
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    fireEvent.click(button); // no double submission
    expect(load).toHaveBeenCalledOnce();
    await act(async () => {
      finish({ status: "ready", assembled: await assembled("dark") });
    });
    expect(screen.getByRole("button", { name: "Revenir à ma collection" })).toBeTruthy();
  });

  it("a comparison that cannot be assembled keeps the family's own Preview and says so", async () => {
    const { container } = await renderOpen({ load: vi.fn(async () => ({ status: "unavailable" as const })) });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Voir avec l'autre collection" }));
    });
    expect(screen.getByRole("alert").textContent).toBe("Une erreur est survenue.");
    expect(container.querySelector("[data-preview-comparison]")).toBeNull();
  });

  it("closing the Preview forgets the comparison", async () => {
    const load = vi.fn(async () => ({ status: "ready" as const, assembled: await assembled("dark") }));
    const { container } = await renderOpen({ load });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Voir avec l'autre collection" }));
    });
    fireEvent.click(screen.getByRole("button", { name: "Revenir à la création" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Voir l'aperçu" }));
    });
    expect(container.querySelector("[data-preview-comparison]")).toBeNull();
    expect(variantsShown(container).has("dark")).toBe(false);
  });
});
