import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 13-L2 — `saveSkinAction`, the collection choice at T08. */

const { authorizeMemorialForRequest } = vi.hoisted(() => ({ authorizeMemorialForRequest: vi.fn() }));
vi.mock("@/lib/auth/heritage-session", () => ({ authorizeMemorialForRequest }));

const { createServerSupabaseClient } = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn().mockResolvedValue({ fake: "session-scoped-client" }),
}));
vi.mock("@/lib/supabase/server-client", () => ({ createServerSupabaseClient }));

const { createSupabaseMemorialEditRepository, load, commitConfiguration } = vi.hoisted(() => ({
  createSupabaseMemorialEditRepository: vi.fn(),
  load: vi.fn(),
  commitConfiguration: vi.fn(),
}));
const { MemorialEditConflictError } = vi.hoisted(() => ({
  MemorialEditConflictError: class MemorialEditConflictError extends Error {
    readonly code = "MEMORIAL_EDIT_CONFLICT";
  },
}));
createSupabaseMemorialEditRepository.mockImplementation(() => ({
  load,
  commitDraft: vi.fn(),
  commitConfiguration,
}));
vi.mock("@/lib/adapters/supabase/memorial-edit-repository", () => ({
  createSupabaseMemorialEditRepository,
  MemorialEditConflictError,
}));

const { saveSkinAction } = await import("./hero-reveal-actions");

function snapshot(skin = "intemporel", status: "draft" | "published" = "draft") {
  return {
    status,
    firstPublishedAt: status === "published" ? "2026-10-01T10:00:00Z" : null,
    language: "fr",
    skin,
    skinVariant: "dark",
    draft: { content: {}, updatedAt: "2026-10-18T10:00:00Z", revision: 1 },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  authorizeMemorialForRequest.mockResolvedValue({ status: "granted", ownerId: "owner-a", memorialId: "memorial-a" });
  load.mockResolvedValue(snapshot());
  commitConfiguration.mockResolvedValue(undefined);
});

describe("saveSkinAction — choix de collection (13-L2)", () => {
  it("garder Intemporel n'écrit rien", async () => {
    await expect(saveSkinAction("memorial-a", "intemporel", "intemporel")).resolves.toEqual({ status: "saved" });
    expect(commitConfiguration).not.toHaveBeenCalled();
  });

  it("Épure ouverte à toutes les familles (décision PO 2026-12-15) : choisir Épure écrit la collection", async () => {
    await expect(saveSkinAction("memorial-a", "intemporel", "epure")).resolves.toEqual({ status: "saved" });
    expect(commitConfiguration).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      memorialId: "memorial-a",
      ownerId: "owner-a",
      target: "skin",
      expectedValue: "intemporel",
      value: "epure",
      mutationTargets: ["configuration.skin"],
    }));
  });

  it("revenir d'Épure à Intemporel écrit seulement la collection, avec les identifiants vérifiés", async () => {
    load.mockResolvedValue(snapshot("epure"));
    await expect(saveSkinAction("claimed-id", "epure", "intemporel")).resolves.toEqual({ status: "saved" });
    expect(load).toHaveBeenCalledWith("memorial-a");
    expect(commitConfiguration).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      memorialId: "memorial-a",
      ownerId: "owner-a",
      target: "skin",
      expectedValue: "epure",
      value: "intemporel",
      mutationTargets: ["configuration.skin"],
    }));
  });

  it("après publication : même CAS, le choix reste privé", async () => {
    load.mockResolvedValue(snapshot("epure", "published"));
    await saveSkinAction("memorial-a", "epure", "intemporel");
    expect(commitConfiguration).toHaveBeenCalledWith(expect.objectContaining({ expectedStatus: "published", target: "skin" }));
  });

  it("conflit concurrent : réponse conflict, jamais un faux succès", async () => {
    load.mockResolvedValue(snapshot("epure"));
    commitConfiguration.mockRejectedValue(new MemorialEditConflictError());
    await expect(saveSkinAction("memorial-a", "epure", "intemporel")).resolves.toEqual({ status: "conflict" });
  });

  it.each([["intemporel", "baroque"], ["intemporel", ""], ["x", "intemporel"], ["intemporel", "EPURE"]])(
    "refuse %j → %j avant toute autorisation",
    async (expected, value) => {
      await expect(saveSkinAction("memorial-a", expected, value)).rejects.toThrow();
      expect(authorizeMemorialForRequest).not.toHaveBeenCalled();
    },
  );

  it("refuse le mémorial d'un autre propriétaire", async () => {
    authorizeMemorialForRequest.mockResolvedValue({ status: "denied" });
    await expect(saveSkinAction("not-mine", "intemporel", "intemporel")).rejects.toThrow();
    expect(load).not.toHaveBeenCalled();
  });

  it("n'accepte ni acteur ni propriétaire en paramètre et n'utilise pas le client service_role", () => {
    const source = readFileSync(path.resolve(import.meta.dirname, "hero-reveal-actions.ts"), "utf8");
    const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    const signature = code.match(/export async function saveSkinAction\(([\s\S]*?)\):/);
    expect((signature as RegExpMatchArray)[1].split(",").map((p) => p.trim()).filter(Boolean))
      .toEqual(["memorialId: string", "expectedSkin: string", "skin: string"]);
    expect(code).not.toMatch(/createServiceRoleSupabaseClient/);
  });
});
