import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PremiumGift, PremiumGiftPage } from "@/lib/admin/premium-gifts";

const mocks = vi.hoisted(() => ({ loadPremiumGifts: vi.fn(), createPremiumGift: vi.fn(), changePremiumGift: vi.fn() }));
vi.mock("@/lib/admin/premium-gifts-session", () => mocks);
vi.mock("../_components/NotificationBell", () => ({ NotificationBell: () => null, NotificationBellLoading: () => null, BellPictogram: () => null }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); }, useRouter: () => ({ refresh: vi.fn() }) }));

const { default: Page, dynamic } = await import("./page");
const { changePremiumGiftAction, offerPremiumGiftAction } = await import("./actions");

const ID = "c5000000-0000-4000-8000-000000000001";
const MEMORIAL = "0b8f3c1e-5a4d-4c2b-9e7f-000000000001";
const gift = (over: Partial<PremiumGift>): PremiumGift => ({
  id: ID, status: "available", createdAt: "2026-07-14T12:00:00+00:00", expiresAt: "2027-07-14T12:00:00+00:00", usedAt: null, memorial: null, ...over,
});
const ready = (value: Partial<PremiumGiftPage>) => mocks.loadPremiumGifts.mockResolvedValue({
  status: "ready",
  value: { open: true, months: 12, created: 0, used: 0, available: 0, expired: 0, revoked: 0, items: [], page: 1, pageCount: 1, ...value },
});
const render = async (page?: string) => renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ page }) }));

describe("Cadeaux Premium", () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it("répond 404 sans accès administrateur", async () => {
    mocks.loadPremiumGifts.mockResolvedValue({ status: "denied" });
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(dynamic).toBe("force-dynamic");
  });

  it("affiche les trois nombres, l’historique, les dates et le dossier", async () => {
    ready({
      created: 45, used: 2, available: 42, expired: 1, page: 2, pageCount: 3,
      items: [
        gift({ status: "redeemed", usedAt: "2026-08-01T12:00:00+00:00", memorial: { id: MEMORIAL, deleted: false } }),
        gift({ id: "2", status: "held", usedAt: "2026-08-02T12:00:00+00:00", memorial: { id: MEMORIAL, deleted: true } }),
        gift({ id: "3" }), gift({ id: "4", status: "expired" }),
      ],
    });
    const markup = await render("2");
    expect(mocks.loadPremiumGifts).toHaveBeenCalledWith(2);
    for (const text of ["<dt>Créés</dt><dd>45</dd>", "<dt>Utilisés</dt><dd>2</dd>", "<dt>Disponibles</dt><dd>42</dd>", "Également : 1 expiré.",
      "Un cadeau n’est pas une vente", "Utilisé, à vérifier", ">Disponible<", ">Expiré<", "14 juil. 2026, 14:00", "1 août 2026", "Hommage supprimé", "Aucun hommage",
      `/admin?kind=memorialId&amp;q=${MEMORIAL}#resultats`, "Page 2 sur 3", 'href="/admin/cadeaux"', 'href="/admin/cadeaux?page=3"', "Offrir un hommage"]) {
      expect(markup).toContain(text);
    }
    expect(markup.match(/Voir le dossier de/g)).toHaveLength(1);
    expect(markup).not.toMatch(/HH1|[0-9a-f]{64}/);
    expect(markup).not.toContain(ID);
    // Seul un cadeau encore disponible se gère.
    expect(markup.match(/aria-label="Gérer le cadeau créé le 14 juillet 2026 à 14:00, heure de Paris"/g)).toHaveLength(1);
  });

  it("ne propose aucune action sans le journal des droits, ou si la lecture échoue", async () => {
    ready({ open: false, created: 1, available: 1, items: [gift({})] });
    const closed = await render();
    expect(closed).toContain("La création de cadeaux est momentanément indisponible.");
    expect(closed).toContain(">Disponible<");
    expect(closed).not.toContain("<button");

    mocks.loadPremiumGifts.mockResolvedValue({ status: "error" });
    const failed = await render();
    expect(failed).toContain("La lecture a échoué.");
    expect(failed).not.toContain("<dt>Créés</dt>");
    expect(failed).not.toContain("<button");
  });

  it("ne lit que la demande et le code", async () => {
    const form = (fields: Record<string, string>) => { const data = new FormData(); Object.entries(fields).forEach(([k, v]) => data.set(k, v)); return data; };
    expect(await offerPremiumGiftAction(form({ operationId: "x" }))).toEqual({ status: "failed" });
    expect(mocks.createPremiumGift).not.toHaveBeenCalled();
    await offerPremiumGiftAction(form({ operationId: ID, code: "123 456", offerId: "juif", adminAuthUserId: MEMORIAL }));
    expect(mocks.createPremiumGift).toHaveBeenCalledExactlyOnceWith({ operationId: ID, code: "123456" });

    for (const fields of [{ giftId: "x", change: "revoke" }, { giftId: ID, change: "extend" }]) {
      expect(await changePremiumGiftAction(form(fields))).toEqual({ status: "failed" });
    }
    expect(mocks.changePremiumGift).not.toHaveBeenCalled();
    await changePremiumGiftAction(form({ giftId: ID, change: "revoke", adminAuthUserId: MEMORIAL }));
    expect(mocks.changePremiumGift).toHaveBeenCalledExactlyOnceWith({ giftId: ID, change: "revoke", code: null });
  });
});
