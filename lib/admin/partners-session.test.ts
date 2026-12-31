import { beforeEach, describe, expect, it, vi } from "vitest";

/** INFLUENCE-01 — toute lecture exige l'administration, toute écriture la double authentification récente. */
const mocks = vi.hoisted(() => ({
  requireAdminForRequest: vi.fn(), authorize: vi.fn(), runtime: vi.fn(), managerRuntime: vi.fn(), reconcileAll: vi.fn(),
  repository: { overview: vi.fn(), settings: vi.fn(), sheet: vi.fn(), exportAccounting: vi.fn(), save: vi.fn(), createInvitation: vi.fn(), recordPayout: vi.fn(), decide: vi.fn(),
    revokeAccess: vi.fn(), cancelPayout: vi.fn(), saveSettings: vi.fn(), confirmVat: vi.fn(), verifyBusiness: vi.fn(), openPayouts: vi.fn(), settleDebt: vi.fn() },
}));
vi.mock("./admin-session", () => ({ requireAdminForRequest: mocks.requireAdminForRequest }));
vi.mock("./sensitive-access", () => ({ authorizeSensitiveOperation: mocks.authorize }));
vi.mock("@/lib/partners/runtime", () => ({ partnerRepositoryRuntime: mocks.runtime, partnerManagerRuntime: mocks.managerRuntime, reconcilePartnerSales: mocks.reconcileAll }));
vi.mock("@/lib/supabase/server-client", () => ({ createServerSupabaseClient: vi.fn() }));
vi.mock("next/navigation", () => ({ unstable_rethrow: () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/site-url", () => ({ getSiteUrl: async () => "https://h.exemple" }));

const session = await import("./partners-session");
const actions = await import("@/app/admin/partenaires/actions");
const { GET } = await import("@/app/admin/partenaires/export/route");
const { invitationHash } = await import("@/lib/partners/space-session");
const { PartnerRepositoryError } = await import("@/lib/partners/partner-repository");

const ID = "00000000-0000-4000-8000-000000000001";
const SALE = "00000000-0000-4000-8000-000000000002";
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};
const PAYOUT = { partnerId: ID, requestId: SALE, saleIds: SALE, amount: "17,85", paidOn: "2026-12-31", reference: "VIR-1", statement: "yes" };
const VAT = { rate: "0", confirmedOn: "2026-12-30", evidence: "Expert-comptable" };
const PARTNER = { display_name: "Camille", contact_email: "camille@exemple.fr", code: "CAMILLE10", discount: "10", commission: "20", established_in_france: "yes" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.requireAdminForRequest.mockResolvedValue({ status: "granted" });
  mocks.authorize.mockResolvedValue({ adminAuthUserId: "admin" });
  mocks.runtime.mockReturnValue(mocks.repository);
});

describe("lectures", () => {
  it("INF-T16 — un partenaire connecté n'est pas l'administration : rien n'est lu", async () => {
    mocks.requireAdminForRequest.mockResolvedValue({ status: "denied" });
    expect(await session.loadPartners()).toEqual({ status: "denied" });
    expect(await session.loadPartnerSheet(ID, 1)).toEqual({ status: "denied" });
    expect((await GET(new Request("https://h.exemple/x?from=2026-01-01&to=2026-12-31"))).status).toBe(404);
    expect((await GET(new Request("https://h.exemple/x?from=n"))).status).toBe(404);
    expect(mocks.runtime).not.toHaveBeenCalled();
  });
  it("programme fermé : indisponible, jamais zéro", async () => {
    mocks.runtime.mockReturnValue(null);
    expect(await session.loadPartners()).toEqual({ status: "unavailable" });
  });
  it("export : dates vérifiées, fichier jamais mis en cache", async () => {
    mocks.repository.exportAccounting.mockResolvedValue({ entries: [], payouts: [] });
    expect((await GET(new Request("https://h.exemple/x?from=2026-12-31&to=2026-01-01"))).status).toBe(400);
    const response = await GET(new Request(`https://h.exemple/x?from=2026-01-01&to=2026-12-31&partner=${ID}`));
    expect([response.status, response.headers.get("cache-control")]).toEqual([200, "no-store"]);
    expect(response.headers.get("content-disposition")).toContain("heritage-partenaires-2026-01-01-2026-12-31.csv");
    expect(mocks.repository.exportAccounting).toHaveBeenLastCalledWith("2026-01-01", "2026-12-31", ID);
  });
});

describe("écritures", () => {
  it.each(["denied", "locked", "code_required", "code_refused", "too_many_codes", "failed"] as const)("refus %s : rien n'est tenté", async (status) => {
    mocks.authorize.mockResolvedValue({ status });
    const answers = await Promise.all([
      actions.savePartnerAction(form(PARTNER)), actions.activatePartnerAction(form({ partnerId: ID })), actions.stopPartnerAction(form({ partnerId: ID, status: "closed", reason: "fin" })),
      actions.invitePartnerAction(form({ partnerId: ID })), actions.revokeAccessAction(form({ partnerId: ID })), actions.decideSalesAction(form({ partnerId: ID, decision: "validate", saleIds: SALE, reason: "examen" })),
      actions.recordPayoutAction(form(PAYOUT)), actions.cancelPayoutAction(form({ payoutId: ID, reason: "erreur" })), actions.reconcileAction(form({})),
      actions.saveSettingsAction(form({ discount: "10", commission: "20", validation_delay_days: "30", referral_days: "90", payout_threshold: "50" })), actions.confirmVatAction(form(VAT)),
      actions.verifyBusinessAction(form({ partnerId: ID, checked: "yes", evidence: "Annuaire" })), actions.openPayoutsAction(form({ checked: "yes", evidence: "Relevé" })),
      actions.settleDebtAction(form({ partnerId: ID, kind: "waiver", amount: "21.42", reason: "geste" })),
    ]);
    for (const answer of answers) expect(answer.status).toBe(status.includes("code") ? "code" : "refused");
    expect(mocks.runtime).not.toHaveBeenCalled();
  });

  it("le code de double authentification vient du formulaire et n'est jamais transmis plus loin", async () => {
    mocks.repository.save.mockResolvedValue({ outcome: "saved", partner_id: ID, verification_lost: false });
    expect(await actions.savePartnerAction(form({ ...PARTNER, totp: "123 456" }))).toMatchObject({ status: "done", open: `/admin/partenaires/${ID}` });
    expect(mocks.authorize).toHaveBeenCalledExactlyOnceWith("123456");
    expect(JSON.stringify(mocks.repository.save.mock.calls)).not.toContain("123456");
  });

  it("INF-T16 — l'invitation : jeton affiché une fois, empreinte seule en base, aucun courriel", async () => {
    mocks.repository.createInvitation.mockResolvedValue({ outcome: "created", expires_at: "2027-01-07T10:00:00Z" });
    const answer = await actions.invitePartnerAction(form({ partnerId: ID }));
    const token = /\/partenaire\/invitation\/([A-Za-z0-9_-]{43})\n/.exec(answer.copy ?? "")?.[1];
    expect(token).toBeDefined();
    expect(mocks.repository.createInvitation).toHaveBeenCalledExactlyOnceWith("admin", ID, invitationHash(token!), 7);
    expect(answer.message).toContain("Aucun e-mail n’a été envoyé");
  });

  it("INF-T18 — versement : montant recalculé par la base, écart et doublon dits clairement", async () => {
    mocks.repository.recordPayout.mockResolvedValueOnce({ outcome: "refused", reason: "amount_changed", expected_cents: 1190 });
    expect((await actions.recordPayoutAction(form(PAYOUT))).message).toMatch(/11,90/);
    mocks.repository.recordPayout.mockResolvedValueOnce({ outcome: "refused", reason: "reference_already_recorded" });
    expect((await actions.recordPayoutAction(form(PAYOUT))).status).toBe("refused");
    mocks.repository.recordPayout.mockResolvedValueOnce({ outcome: "recorded", payout_id: ID, replayed: true });
    expect((await actions.recordPayoutAction(form(PAYOUT))).message).toContain("déjà enregistré");
    expect(mocks.repository.recordPayout).toHaveBeenLastCalledWith("admin", { requestId: SALE, partnerId: ID, saleIds: [SALE], amountCents: 1785, paidOn: "2026-12-31", reference: "VIR-1", note: null, recovered: false });
    for (const bad of [{ amount: "0" }, { amount: "-5" }, { paidOn: "hier" }, { reference: "" }, { saleIds: "x" }, { statement: "" }]) expect((await actions.recordPayoutAction(form({ ...PAYOUT, ...bad }))).status).toBe("refused");
    expect(mocks.repository.recordPayout).toHaveBeenCalledTimes(3);
  });

  it("INF-A01 — la confirmation fiscale exige une date et une origine ; sans elle, l'activation le dit", async () => {
    for (const bad of [{ rate: "31" }, { rate: "" }, { confirmedOn: "" }, { evidence: "" }]) expect((await actions.confirmVatAction(form({ ...VAT, ...bad }))).status).toBe("refused");
    expect(mocks.repository.confirmVat).not.toHaveBeenCalled();
    expect((await actions.confirmVatAction(form(VAT))).status).toBe("done");
    expect(mocks.repository.confirmVat).toHaveBeenCalledExactlyOnceWith("admin", 0, "2026-12-30", "Expert-comptable");
    mocks.managerRuntime.mockReturnValue({ activate: async () => ({ status: "refused", reason: "vat_unconfirmed" }) });
    expect((await actions.activatePartnerAction(form({ partnerId: ID }))).message).toContain("aucune confirmation fiscale");
    mocks.managerRuntime.mockReturnValue({ activate: async () => ({ status: "refused", reason: "business_unverified" }) });
    expect((await actions.activatePartnerAction(form({ partnerId: ID }))).message).toContain("identité professionnelle");
  });

  it("INF-A02 — toute intervention sur une vente porte un motif", async () => {
    mocks.repository.decide.mockResolvedValue({ outcome: "decided", done: 1, skipped: 0 });
    for (const decision of ["validate", "reject", "restore"]) expect((await actions.decideSalesAction(form({ partnerId: ID, decision, saleIds: SALE }))).status).toBe("refused");
    expect(mocks.repository.decide).not.toHaveBeenCalled();
    expect((await actions.decideSalesAction(form({ partnerId: ID, decision: "validate", saleIds: SALE, reason: "Anomalie examinée" }))).status).toBe("done");
    expect(mocks.repository.decide).toHaveBeenCalledExactlyOnceWith("admin", ID, [SALE], "validate", "Anomalie examinée");
  });

  it("INF-A03/R — seuil, suspension et ressaisie sont expliqués", async () => {
    mocks.repository.recordPayout.mockResolvedValueOnce({ outcome: "refused", reason: "below_threshold", expected_cents: 5000 });
    expect((await actions.recordPayoutAction(form(PAYOUT))).message).toMatch(/n’atteint pas 50,00.*reporté/);
    mocks.repository.recordPayout.mockResolvedValueOnce({ outcome: "refused", reason: "payouts_suspended" });
    expect((await actions.recordPayoutAction(form(PAYOUT))).message).toContain("relevé bancaire");
    mocks.repository.recordPayout.mockResolvedValueOnce({ outcome: "refused", reason: "amount_changed", expected_cents: 1190 });
    expect((await actions.recordPayoutAction(form({ ...PAYOUT, recovered: "yes" }))).message).toContain("ne peuvent pas expliquer");
    expect(mocks.repository.recordPayout).toHaveBeenLastCalledWith("admin", expect.objectContaining({ recovered: true }));
  });

  it("INF-R — ouvrir les versements relit tout d'abord ; une relecture inachevée n'ouvre rien", async () => {
    const opening = form({ checked: "yes", evidence: "Relevé de décembre" });
    expect((await actions.openPayoutsAction(form({ evidence: "Relevé" }))).status).toBe("refused");
    for (const incomplete of [{ complete: false, failed: 0 }, { complete: true, failed: 1 }]) {
      mocks.reconcileAll.mockResolvedValueOnce(incomplete);
      expect((await actions.openPayoutsAction(opening)).message).toContain("restent suspendus");
    }
    expect(mocks.repository.openPayouts).not.toHaveBeenCalled();
    mocks.reconcileAll.mockResolvedValueOnce({ complete: true, failed: 0 });
    mocks.repository.openPayouts.mockResolvedValueOnce({ outcome: "opened" });
    expect((await actions.openPayoutsAction(opening)).status).toBe("done");
  });

  it("INF-A05 — solde négatif : motif obligatoire, montant reconfirmé par la base", async () => {
    const debt = { partnerId: ID, kind: "waiver", amount: "21.42", reason: "Geste exceptionnel" };
    for (const bad of [{ reason: "" }, { kind: "erase" }, { amount: "0" }]) expect((await actions.settleDebtAction(form({ ...debt, ...bad }))).status).toBe("refused");
    expect(mocks.repository.settleDebt).not.toHaveBeenCalled();
    mocks.repository.settleDebt.mockResolvedValueOnce({ outcome: "refused", reason: "amount_changed", expected_cents: 4284 });
    expect((await actions.settleDebtAction(form(debt))).message).toMatch(/42,84/);
    mocks.repository.settleDebt.mockResolvedValueOnce({ outcome: "settled", amount_cents: 2142 });
    expect((await actions.settleDebtAction(form(debt))).message).toMatch(/Renonciation à 21,42/);
    expect(mocks.repository.settleDebt).toHaveBeenLastCalledWith("admin", ID, "waiver", 2142, "Geste exceptionnel");
  });

  it("INF-A04 — vérification professionnelle : confirmée par une personne, perdue si l'identité change", async () => {
    expect((await actions.verifyBusinessAction(form({ partnerId: ID, evidence: "Annuaire" }))).status).toBe("refused");
    expect(mocks.repository.verifyBusiness).not.toHaveBeenCalled();
    mocks.repository.verifyBusiness.mockResolvedValueOnce({ outcome: "refused", reason: "business_incomplete" });
    expect((await actions.verifyBusinessAction(form({ partnerId: ID, checked: "yes", evidence: "Annuaire" }))).message).toContain("incomplète");
    mocks.repository.save.mockResolvedValue({ outcome: "saved", partner_id: ID, verification_lost: true });
    expect((await actions.savePartnerAction(form({ ...PARTNER, partnerId: ID }))).message).toContain("vérifiez-la de nouveau");
  });

  it("une panne ne dit jamais que rien n'a été fait", async () => {
    mocks.repository.recordPayout.mockRejectedValueOnce(new Error("socket"));
    expect((await actions.recordPayoutAction(form(PAYOUT))).message).toContain("Rechargez la page");
    mocks.repository.recordPayout.mockRejectedValueOnce(new PartnerRepositoryError("invalid", "x"));
    expect((await actions.recordPayoutAction(form(PAYOUT))).message).toContain("Rien n’a été modifié");
  });

  it("sans clé Stripe utilisable, aucune activation", async () => {
    mocks.managerRuntime.mockReturnValue(null);
    expect((await actions.activatePartnerAction(form({ partnerId: ID }))).message).toContain("Rien n’a été modifié");
  });

  it("INF-T19 — la relecture dit ce qui reste à reprendre", async () => {
    mocks.reconcileAll.mockResolvedValue({ examined: 3, recorded: 2, failed: 1, validated: 4, complete: false });
    mocks.managerRuntime.mockReturnValue({ closePromotions: async () => ({ closed: 0, remaining: 1 }) });
    const { message } = await actions.reconcileAction(form({}));
    for (const part of ["2 ventes mises à jour", "4 commissions arrivées à échéance", "relancez-la", "1 vente n’a pas pu être relue", "à fermer chez Stripe"]) expect(message).toContain(part);
  });
});
