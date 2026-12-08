import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { authorizeCommerceAdmin, readCommerce, runtime } = vi.hoisted(() => ({
  authorizeCommerceAdmin: vi.fn(), readCommerce: vi.fn(),
  runtime: {
    summary: vi.fn(), listOrders: vi.fn(), listPayments: vi.fn(), listIncidents: vi.fn(),
    orderSheet: vi.fn(), currentPrice: vi.fn(), priceSnapshots: vi.fn(),
  },
}));
vi.mock("@/lib/admin/commerce-access", () => ({ authorizeCommerceAdmin, readCommerce }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));

import AdminSalesPage, { dynamic } from "./page";
import OrderList from "./commandes/page";
import OrderPage from "./commandes/[id]/page";
import PaymentList from "./paiements/page";
import IncidentList from "./incidents/page";
import PricingPage from "./tarification/page";
import { money } from "./display";
import { salesQuery } from "./query";

const period = { du: "2026-10-25", au: "2026-10-26" };
const searchParams = Promise.resolve(period);
const id = "12000000-0000-4000-8000-000000000001";
const after = "2026-10-25T02:10:00.123456+00:00";
const context = { adminAuthUserId: id, capabilities: ["commerce.read"] };

beforeEach(() => {
  vi.resetAllMocks();
  authorizeCommerceAdmin.mockResolvedValue({ status: "granted" });
  readCommerce.mockImplementation((read) => read(runtime, context));
});

describe("consultations Ventes", () => {
  it.each([
    ["vue", () => AdminSalesPage({ searchParams })],
    ["commandes", () => OrderList({ searchParams })],
    ["fiche", () => OrderPage({ params: Promise.resolve({ id }) })],
    ["paiements", () => PaymentList({ searchParams })],
    ["incidents", () => IncidentList({ searchParams })],
    ["tarification", () => PricingPage()],
  ])("contrôle l’accès direct (%s) et refuse avant toute lecture", async (_name, page) => {
    authorizeCommerceAdmin.mockResolvedValue({ status: "denied" });
    await expect(page()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(readCommerce).not.toHaveBeenCalled();
    expect(dynamic).toBe("force-dynamic");
  });

  it("refuse la requête suivante après retrait de l’autorisation", async () => {
    runtime.summary.mockResolvedValue({ status: "unavailable" });
    authorizeCommerceAdmin.mockResolvedValueOnce({ status: "granted" }).mockResolvedValueOnce({ status: "denied" });
    await expect(AdminSalesPage({ searchParams })).resolves.toBeTruthy();
    await expect(AdminSalesPage({ searchParams })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(readCommerce).toHaveBeenCalledOnce();
  });

  it.each([
    ["unavailable", "Consultation indisponible"],
    ["recovery_locked", "Consultation suspendue"],
    ["invalid", "Critères invalides"],
    ["not_found", "Commande introuvable"],
  ])("restitue %s sans zéro commercial ni message brut", async (status, title) => {
    runtime.orderSheet.mockResolvedValue({ status, message: "URL INTERNE ET SECRET", field: "brut" });
    const markup = renderToStaticMarkup(await OrderPage({ params: Promise.resolve({ id }) }));
    expect(markup).toContain(title);
    expect(markup).not.toMatch(/<table|URL INTERNE|brut|0,00/);
  });

  it("sépare les devises, les commandes et les encaissements", async () => {
    runtime.summary.mockResolvedValue({ status: "ok", data: {
      outcome: "ok", environment: "test", orders: { created: 8, processing: 2 },
      incidents: { open: 1 }, open_incidents_all_periods: 2,
      money: [
        { currency: "eur", payments_confirmed: 3, collected_gross_cents: 16030 },
        { currency: "usd", payments_confirmed: 1, collected_gross_cents: 10037 },
      ],
    } });
    const markup = renderToStaticMarkup(await AdminSalesPage({ searchParams }));
    expect(runtime.summary).toHaveBeenCalledWith(context, {
      from: "2026-10-25T00:00:00.000Z", to: "2026-10-27T00:00:00.000Z",
    });
    expect(markup).toContain("Flux en EUR");
    expect(markup).toContain("Flux en USD");
    expect(markup).toContain(money(16030, "eur"));
    expect(markup).toContain(money(10037, "usd"));
    expect(markup).not.toContain("260,67");
    expect(markup).not.toContain("0,00");
  });

  it("garde les filtres et le curseur natif de précision microseconde sans retrier les commandes", async () => {
    runtime.listOrders.mockResolvedValue({ status: "ok", data: {
      outcome: "ok", next_cursor: { after_created_at: after, after_id: id }, items: [
        { order_id: id, admin_ref: "CMD-120000000000", unit_amount_cents: 12000, currency: "eur", payment_state: "paid" },
        { admin_ref: "CMD-AB0000000000", unit_amount_cents: 10000, currency: "eur", payment_state: "paid" },
      ],
    } });
    const markup = renderToStaticMarkup(await OrderList({ searchParams: Promise.resolve({
      ...period, paiement: "paid", incident: "non", apres: after, id, environment: "live",
    }) }));
    expect(runtime.listOrders).toHaveBeenCalledWith(context, expect.objectContaining({
      paymentState: "paid", hasOpenIncident: false, cursor: { after, afterId: id }, limit: 20,
    }));
    expect(markup).toContain("Page suivante");
    expect(markup).toContain("Première page");
    expect(markup).toContain("paiement=paid");
    expect(markup).toContain(encodeURIComponent(after));
    expect(markup.indexOf("CMD-120000000000")).toBeLessThan(markup.indexOf("CMD-AB0000000000"));
  });

  it("refuse les dates normalisées à tort, les périodes excessives et les filtres répétés", async () => {
    expect(salesQuery({ du: "2026-02-31", au: "2026-03-05" })).toBeNull();
    expect(salesQuery({ du: "2026-01-01", au: "2027-01-02" })).toBeNull();
    expect(salesQuery({ ...period, apres: after }, "commandes")).toBeNull();
    const markup = renderToStaticMarkup(await OrderList({ searchParams: Promise.resolve({
      ...period, paiement: ["paid", "processing"],
    }) }));
    expect(markup).toContain("Critères invalides");
    expect(readCommerce).not.toHaveBeenCalled();
  });

  it("montre les traces d’un hommage supprimé sans identifiant d’hommage ni contenu", async () => {
    runtime.orderSheet.mockResolvedValue({ status: "ok", data: {
      outcome: "found", order: { admin_ref: "CMD-120000000000", price: { currency: "eur" } },
      memorial: { deleted: true, memorial_id: "PRIVATE_MEMORIAL_ID", title: "PRIVATE_CONTENT" },
      payments: [], transitions: { items: [] }, ledger: { items: [] }, incidents: [],
    } });
    const markup = renderToStaticMarkup(await OrderPage({ params: Promise.resolve({ id }) }));
    expect(runtime.orderSheet).toHaveBeenCalledWith(context, id);
    expect(markup).toContain("Définitivement supprimé");
    expect(markup).toContain("CMD-120000000000");
    expect(markup).not.toMatch(/PRIVATE_MEMORIAL_ID|PRIVATE_CONTENT/);
  });

  it("refuse un retrait de capacité entre les deux lectures de tarification", async () => {
    runtime.currentPrice.mockResolvedValue({ status: "ok", data: { amountMinor: 11900, currency: "EUR" } });
    runtime.priceSnapshots.mockResolvedValue({ status: "denied" });
    await expect(PricingPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(readCommerce).toHaveBeenCalledTimes(2);
  });

  it("distingue un tarif absent de l’historique tarifaire vide", async () => {
    runtime.currentPrice.mockResolvedValue({ status: "not_configured" });
    runtime.priceSnapshots.mockResolvedValue({ status: "ok", data: { outcome: "ok", snapshots: [] } });
    const markup = renderToStaticMarkup(await PricingPage());
    expect(markup).toContain("Tarif courant absent");
    expect(markup).toContain("Aucun tarif historique");
    expect(markup).not.toMatch(/119|0,00/);
  });

  it("formate exactement les centimes, y compris au-delà de la précision décimale du quotient flottant", () => {
    expect(money(Number.MAX_SAFE_INTEGER, "eur")).toMatch(/,91\sEUR$/);
    expect(money(null, "eur")).toBe("Indisponible");
    expect(money(0, undefined)).toBe("Indisponible");
  });
});
