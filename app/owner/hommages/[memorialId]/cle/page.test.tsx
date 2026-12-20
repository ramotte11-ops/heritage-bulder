// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { loadFamilySpace, redirect, notFound } = vi.hoisted(() => ({
  loadFamilySpace: vi.fn(),
  redirect: vi.fn((path: string) => { throw new Error(`redirect ${path}`); }),
  notFound: vi.fn(() => { throw new Error("not found"); }),
}));

vi.mock("@/lib/owner/load-family-space", () => ({ loadFamilySpace }));
vi.mock("@/lib/media/server-media-engine", () => ({ createServerMediaEngineDeps: () => ({}) }));
vi.mock("@/lib/owner/load-tribute-photos", () => ({ loadTributePhotos: async () => new Map() }));
vi.mock("./actions", () => ({ keyConversionAction: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect, notFound }));
vi.mock("@/components/commerce/CommercePage", () => ({ CommercePage: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/components/commerce/KeyConversionFlow", () => ({
  KeyConversionFlow: ({ target, builderHref, language, returnToPreview }: { target: { memorialId: string }; builderHref: string; language: string; returnToPreview: boolean }) => (
    <a href={builderHref} data-language={language} data-preview={returnToPreview}>{target.memorialId}</a>
  ),
}));

const { default: Page } = await import("./page");
const memorialId = "11111111-1111-4111-8111-111111111111";
const tribute = { id: memorialId, state: "in_preparation", language: "es", displayName: "Camille", years: null, publicSlug: null };

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("UX14: key conversion from the authorized tribute", () => {
  it("returns the original draft to its preview, in the selected language", async () => {
    loadFamilySpace.mockResolvedValue({ status: "ready", tributes: [tribute], actor: {} });
    render(await Page({ params: Promise.resolve({ memorialId }), searchParams: Promise.resolve({ langue: "en", apercu: "1" }) }));
    const link = screen.getByRole("link", { name: memorialId });
    expect(link.getAttribute("href")).toBe(`/builder/${memorialId}?apercu=1`);
    expect(link.getAttribute("data-language")).toBe("en");
    expect(link.getAttribute("data-preview")).toBe("true");
  });

  it("preserves the regular family-space navigation and rejects another family’s tribute", async () => {
    loadFamilySpace.mockResolvedValue({ status: "ready", tributes: [tribute], actor: {} });
    render(await Page({ params: Promise.resolve({ memorialId }), searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("link", { name: memorialId }).getAttribute("href")).toBe(`/builder/${memorialId}`);
    await expect(Page({ params: Promise.resolve({ memorialId: "22222222-2222-4222-8222-222222222222" }), searchParams: Promise.resolve({ apercu: "1" }) })).rejects.toThrow("not found");
  });

  it("after session expiry, preserves only the safe internal target path through login", async () => {
    loadFamilySpace.mockResolvedValue({ status: "visitor" });
    await expect(Page({ params: Promise.resolve({ memorialId }), searchParams: Promise.resolve({ langue: "es", apercu: "1" }) })).rejects.toThrow("redirect /login?");
    const url = new URL(redirect.mock.lastCall![0], "https://example.test");
    expect(url.searchParams.get("next")).toBe(`/owner/hommages/${memorialId}/cle`);
    expect(url.searchParams.get("langue")).toBe("es");
  });
});
