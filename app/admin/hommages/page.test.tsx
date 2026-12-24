import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MemorialListItem } from "@/lib/admin/memorial-list";

const { requireAdminForRequest, loadMemorialList } = vi.hoisted(() => ({
  requireAdminForRequest: vi.fn(), loadMemorialList: vi.fn(),
}));
vi.mock("@/lib/admin/admin-session", () => ({ requireAdminForRequest }));
vi.mock("@/lib/admin/memorial-list-session", () => ({ loadMemorialList }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));

const { default: Page, dynamic } = await import("./page");
const { MemorialList } = await import("./MemorialList");

const ID = "cccccccc-cccc-4ccc-8ccc-000000000001";
const item = (overrides: Partial<MemorialListItem> = {}) => ({
  level: "premium", publication: "online", collection: "epure", ownerEmail: "famille@example.test",
  memorial: {
    id: ID, entitlementId: "e", accessLevel: "complet", skin: "epure", publicationState: "online",
    freeDraftRecoveryUntil: null, createdAt: "2026-12-01T10:00:00Z", firstPublishedAt: null, visibleUntil: null,
  },
  ...overrides,
});
const page = async (params = {}) => renderToStaticMarkup(await Page({ searchParams: Promise.resolve(params) }));

async function list(outcome: object, criteria = {}) {
  loadMemorialList.mockResolvedValue(outcome);
  return renderToStaticMarkup(await MemorialList({ criteria: { tri: "recents", page: 1, ...criteria }, search: null }));
}

describe("Hommages", () => {
  beforeEach(() => {
    requireAdminForRequest.mockReset().mockResolvedValue({ status: "granted" });
    loadMemorialList.mockReset().mockResolvedValue({ status: "denied" });
  });

  it("répond 404 avant toute lecture si l’accès est refusé", async () => {
    requireAdminForRequest.mockResolvedValue({ status: "denied" });

    await expect(page()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(loadMemorialList).not.toHaveBeenCalled();
    expect(dynamic).toBe("force-dynamic");
  });

  it("conserve les critères dans le formulaire et propose de les réinitialiser", async () => {
    const filtered = await page({ q: "a@example.test", statut: "hors-ligne" });

    expect(filtered).toContain('value="a@example.test"');
    expect(filtered).toMatch(/<option value="hors-ligne" selected="">/);
    expect(filtered).toContain("Réinitialiser les filtres");
    expect(await page()).not.toContain("Réinitialiser les filtres");
  });

  it("n’affiche aucune liste pour un critère non valide", async () => {
    expect(await page({ q: "dupont" })).toContain("Cette recherche n’est pas valide.");
    expect(await page({ offre: "x" })).toContain("Ce filtre n’est pas valide.");
    expect(loadMemorialList).not.toHaveBeenCalled();
  });

  it("présente un hommage sans identifiant visible, avec l’accès au Support", async () => {
    const markup = await list({ status: "ready", value: { items: [item()], count: 1, page: 1, pageCount: 1 } });

    for (const text of ["1 hommage<", "famille<wbr/>@example.test", "Premium", "Épure", "En ligne", "1 déc. 2026", "Jamais", "Sans échéance"]) {
      expect(markup).toContain(text);
    }
    expect(markup).toContain(`href="/admin?kind=memorialId&amp;q=${ID}#resultats"`);
    expect(markup.replace(/<[^>]*>/g, "")).not.toContain(ID);
    expect(markup).not.toMatch(/Page 1|<form|<button/);
  });

  it("garde les filtres dans la pagination", async () => {
    const markup = await list(
      { status: "ready", value: { items: [item()], count: 51, page: 2, pageCount: 3 } },
      { offre: "premium", page: 2 },
    );

    expect(markup).toContain("51 hommages trouvés");
    expect(markup).toContain('href="/admin/hommages?offre=premium#resultats"');
    expect(markup).toContain('href="/admin/hommages?offre=premium&amp;page=3#resultats"');
  });

  it("distingue aucun hommage, aucun résultat, information indisponible et erreur", async () => {
    const empty = { status: "ready", value: { items: [], count: 0, page: 1, pageCount: 1 } };

    expect(await list(empty)).toContain("Aucun hommage pour le moment.");
    expect(await list(empty, { offre: "premium" })).toContain("Aucun hommage ne correspond à ces critères.");
    expect(await list({ status: "unavailable" })).toContain("Information indisponible.");
    expect(await list({ status: "error" })).toContain("La lecture a échoué.");
  });
});
