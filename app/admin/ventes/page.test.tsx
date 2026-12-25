import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { requireAdminForRequest } = vi.hoisted(() => ({ requireAdminForRequest: vi.fn() }));
const { authorizeCommerceAdmin, verifyAdminCapability, readCommerce, runtime } = vi.hoisted(() => ({
  authorizeCommerceAdmin: vi.fn(), verifyAdminCapability: vi.fn(), readCommerce: vi.fn(),
  runtime: {
    summary: vi.fn(), listOrders: vi.fn(), listPayments: vi.fn(), listIncidents: vi.fn(),
    orderSheet: vi.fn(), priceSnapshots: vi.fn(),
  },
}));
const pricing = vi.hoisted(() => ({
  readActivePrice: vi.fn(), listPriceVersions: vi.fn(), readPriceChange: vi.fn(),
  inspectPricePointer: vi.fn(), preparePriceChange: vi.fn(), priceErrorMessage: vi.fn(),
}));
vi.mock("@/lib/admin/admin-session", () => ({ requireAdminForRequest }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/admin/commerce-access", () => ({ authorizeCommerceAdmin, verifyAdminCapability, readCommerce }));
vi.mock("@/lib/admin/price-access", () => ({ ...pricing, COMMERCE_PRICE_MANAGE_CAPABILITY: "commerce.price.manage" }));
vi.mock("./tarification/actions", () => ({ submitTariff: vi.fn() }));
vi.mock("@/lib/supabase/env", () => ({ getSupabaseServiceRoleEnv: () => ({ serviceRoleKey: "fixture-local" }) }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  redirect: (url: string) => { throw new Error("REDIRECT " + url); },
}));

import AdminSalesPage, { dynamic } from "./page";
import OrderList from "./commandes/page";
import OrderPage from "./commandes/[id]/page";
import PaymentList from "./paiements/page";
import IncidentList from "./incidents/page";
import PricingPage, { dynamic as pricingDynamic } from "./tarification/page";
import OrderPriceSnapshotsPage from "./tarification/instantanes/page";
import { money } from "./display";
import { salesQuery } from "./query";

const period = { du: "2026-10-25", au: "2026-10-26" };
const searchParams = Promise.resolve(period);
const id = "12000000-0000-4000-8000-000000000001";
const after = "2026-10-25T02:10:00.123456+00:00";
const context = { adminAuthUserId: id, capabilities: ["commerce.read"] };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", "test");
  requireAdminForRequest.mockResolvedValue({ status: "denied" });
  authorizeCommerceAdmin.mockResolvedValue({ status: "granted" });
  verifyAdminCapability.mockResolvedValue({ status: "granted", admin: { userId: id, sessionId: id } });
  readCommerce.mockImplementation((read) => read(runtime, context));
});

afterEach(() => { vi.unstubAllEnvs(); });

describe("consultations Ventes", () => {
  it("conduit l’équipe refusée à la page Sécurité, sans aucune lecture", async () => {
    requireAdminForRequest.mockResolvedValue({ status: "granted" });
    authorizeCommerceAdmin.mockResolvedValue({ status: "denied" });
    await expect(AdminSalesPage({ searchParams })).rejects.toThrow("REDIRECT /admin/securite");
    pricing.readActivePrice.mockResolvedValue({ status: "denied" });
    await expect(PricingPage()).rejects.toThrow("REDIRECT /admin/securite");
    expect(readCommerce).not.toHaveBeenCalled();
  });

  it("nomme les paiements réels et refuse des données d’un autre environnement", async () => {
    vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", "live");
    const data = (environment: string) => ({ status: "ok", data: { outcome: "ok", environment, orders: {}, incidents: {}, money: [] } });
    runtime.summary.mockResolvedValue(data("live"));
    const live = renderToStaticMarkup(await AdminSalesPage({ searchParams }));
    expect(live).toContain("Paiements réels");
    expect(live).not.toMatch(/Environnement de test|Consultation indisponible/);
    runtime.summary.mockResolvedValue(data("test"));
    expect(renderToStaticMarkup(await AdminSalesPage({ searchParams }))).toContain("Consultation indisponible");
  });

  it.each([
    ["vue", () => AdminSalesPage({ searchParams })],
    ["commandes", () => OrderList({ searchParams })],
    ["fiche", () => OrderPage({ params: Promise.resolve({ id }) })],
    ["paiements", () => PaymentList({ searchParams })],
    ["incidents", () => IncidentList({ searchParams })],
    ["instantanés tarifaires", () => OrderPriceSnapshotsPage()],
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
      from: "2026-10-24T22:00:00.000Z", to: "2026-10-26T23:00:00.000Z",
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
    // Jours de Paris : 23 h ou 25 h aux changements d'heure, et « aujourd'hui » dès minuit à Paris.
    expect(salesQuery({ du: "2026-03-29", au: "2026-03-29" })?.period).toEqual({ from: "2026-03-28T23:00:00.000Z", to: "2026-03-29T22:00:00.000Z" });
    expect(salesQuery({}, undefined, new Date("2026-06-30T22:30:00Z"))?.values).toMatchObject({ du: "2026-06-02", au: "2026-07-01" });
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

  it("refuse un retrait de capacité entre le tarif actif et l’historique tarifaire", async () => {
    pricing.readActivePrice.mockResolvedValue({ status: "ok", data: { amountMinor: 11900, currency: "EUR" } });
    pricing.listPriceVersions.mockResolvedValue({ status: "denied" });
    await expect(PricingPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(pricing.readActivePrice).toHaveBeenCalledOnce();
    expect(pricing.listPriceVersions).toHaveBeenCalledOnce();
    expect(readCommerce).not.toHaveBeenCalled();
  });

  it("distingue un tarif absent de l’historique tarifaire vide", async () => {
    pricing.readActivePrice.mockResolvedValue({ status: "ok", data: null });
    pricing.listPriceVersions.mockResolvedValue({ status: "ok", data: { items: [], nextCursor: null } });
    const markup = renderToStaticMarkup(await PricingPage({ searchParams: Promise.resolve({ historique: "1" }) }));
    expect(markup).toContain("Tarif courant absent");
    expect(markup).toContain("Aucun tarif historique");
    expect(markup).not.toMatch(/119|0,00/);
  });

  it("contrôle l’accès direct à la tarification avec le contrat dédié", async () => {
    pricing.readActivePrice.mockResolvedValue({ status: "denied" });
    await expect(PricingPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(pricing.listPriceVersions).not.toHaveBeenCalled();
    expect(pricing.readPriceChange).not.toHaveBeenCalled();
    expect(readCommerce).not.toHaveBeenCalled();
    expect(pricingDynamic).toBe("force-dynamic");
  });

  it("distingue le tarif du registre d’un montant préparé, sans appel fournisseur ni mutation", async () => {
    pricing.readActivePrice.mockResolvedValue({ status: "ok", data: { amountMinor: 11900, currency: "EUR" } });
    pricing.listPriceVersions.mockResolvedValue({ status: "ok", data: { items: [
      { versionId: id, amountMinor: 12900, currency: "EUR", state: "verified" },
    ], nextCursor: null } });
    const markup = renderToStaticMarkup(await PricingPage());
    expect(markup).toContain("Tarif actuellement en vigueur");
    expect(markup).toContain(money(11900, "EUR"));
    expect(markup).toContain("Changement en cours");
    expect(markup).toContain(money(12900, "EUR"));
    expect(markup).toContain("Consulter le changement");
    expect(markup).not.toContain("Préparer un nouveau tarif");
    expect(pricing.inspectPricePointer).not.toHaveBeenCalled();
    expect(pricing.preparePriceChange).not.toHaveBeenCalled();
  });

  it("relit le changement en détresse sans révéler d’identifiant d’auteur ou d’empreinte", async () => {
    pricing.readActivePrice.mockResolvedValue({ status: "ok", data: null });
    pricing.readPriceChange.mockResolvedValue({ status: "ok", data: {
      change: { versionId: id, amountMinor: 12900, currency: "EUR", state: "activating", source: "create",
        previousAmountMinor: 11900, createdAt: after, activatedAt: null, createdBy: "AUTEUR_SECRET", confirmation: "EMPREINTE_SECRETE" },
      nextStep: "resume_activation",
    } });
    const markup = renderToStaticMarkup(await PricingPage({ searchParams: Promise.resolve({ version: id }) }));
    expect(pricing.readPriceChange).toHaveBeenCalledWith(id);
    expect(markup).toContain("Activation à reprendre ou à annuler");
    expect(markup).toContain("Reprendre l’activation");
    expect(markup).toContain("Annuler l’activation");
    expect(markup).not.toMatch(/AUTEUR_SECRET|EMPREINTE_SECRETE|Activer ce tarif|Abandonner ce changement/);
  });

  it("transmet le curseur natif des versions et masque les identifiants d’auteurs", async () => {
    pricing.readActivePrice.mockResolvedValue({ status: "ok", data: null });
    pricing.listPriceVersions.mockResolvedValue({ status: "ok", data: {
      items: [{ versionId: id, state: "retired", amountMinor: 11900, currency: "EUR", previousAmountMinor: null,
        createdBy: "AUTEUR_SECRET", createdAt: after, activatedAt: after }],
      nextCursor: { afterCreatedAt: after, afterId: id },
    } });
    const markup = renderToStaticMarkup(await PricingPage({
      searchParams: Promise.resolve({ historique: "1", apres: after, id }),
    }));
    expect(pricing.listPriceVersions).toHaveBeenCalledWith(20, { afterCreatedAt: after, afterId: id });
    expect(markup).toContain("Ancien tarif");
    expect(markup).toContain("Administration HERITAGE");
    expect(markup).toContain(encodeURIComponent(after));
    expect(markup).not.toContain("AUTEUR_SECRET");
  });

  it("masque également le tarif actif si la restauration verrouille la seconde lecture", async () => {
    pricing.readActivePrice.mockResolvedValue({ status: "ok", data: { amountMinor: 11900, currency: "EUR" } });
    pricing.listPriceVersions.mockResolvedValue({ status: "recovery_locked", message: "Restauration en cours" });
    const markup = renderToStaticMarkup(await PricingPage());
    expect(markup).toContain("Consultation suspendue");
    expect(markup).not.toContain(money(11900, "EUR"));
  });

  it("conserve l’accès indépendant aux instantanés financiers des commandes", async () => {
    runtime.priceSnapshots.mockResolvedValue({ status: "ok", data: { outcome: "ok", snapshots: [] } });
    const markup = renderToStaticMarkup(await OrderPriceSnapshotsPage());
    expect(markup).toContain("Aucun tarif historique");
    expect(runtime.priceSnapshots).toHaveBeenCalledWith(context);
    expect(pricing.readActivePrice).not.toHaveBeenCalled();
  });

  it("formate exactement les centimes, y compris au-delà de la précision décimale du quotient flottant", () => {
    expect(money(Number.MAX_SAFE_INTEGER, "eur")).toMatch(/,91\sEUR$/);
    expect(money(null, "eur")).toBe("Indisponible");
    expect(money(0, undefined)).toBe("Indisponible");
  });
});
