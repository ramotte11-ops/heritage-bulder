// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_CARRIED_SPACE, DEMO_EMPTY_SPACE, DEMO_SPACE } from "@/app/pilote/partenaires/demo-data";
import { PartnerDashboard } from "@/components/partners/PartnerDashboard";
import type { PartnerSignInState } from "./session-state";

/** INFLUENCE-01 — accès partenaire : identité de session, code reçu par courriel, une seule réponse. */
const mocks = vi.hoisted(() => ({
  auth: { getSession: vi.fn(), getClaims: vi.fn(), getUser: vi.fn(), signInWithOtp: vi.fn(), verifyOtp: vi.fn(), signOut: vi.fn() },
  repository: { invitation: vi.fn(), acceptInvitation: vi.fn(), space: vi.fn() },
  runtime: vi.fn(),
  takeAuthRequest: vi.fn(),
  redirect: vi.fn((to: string) => { throw new Error(`NEXT_REDIRECT ${to}`); }),
}));
vi.mock("@/lib/supabase/server-client", () => ({ createServerSupabaseClient: async () => ({ auth: mocks.auth }) }));
vi.mock("@/lib/auth/request-limit", () => ({ takeAuthRequest: mocks.takeAuthRequest }));
vi.mock("@/lib/partners/runtime", () => ({ partnerRepositoryRuntime: mocks.runtime }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect, unstable_rethrow: (error: unknown) => { if (String(error).includes("NEXT_")) throw error; } }));

const { loadPartnerSpace, invitationHash } = await import("@/lib/partners/space-session");
const { partnerInvitationAction, partnerSignInAction } = await import("./actions");

const TOKEN = "A".repeat(43);
const START: PartnerSignInState = { step: "email", email: "" };
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};
const signedIn = (amr: unknown = [{ method: "otp", timestamp: 1 }], sub = "user-a") => {
  mocks.auth.getSession.mockResolvedValue({ data: { session: { access_token: "jwt" } }, error: null });
  mocks.auth.getClaims.mockResolvedValue({ data: { claims: { sub, amr } }, error: null });
  mocks.auth.getUser.mockResolvedValue({ data: { user: { id: "user-a", email: "camille@exemple.fr" } }, error: null });
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.runtime.mockReturnValue(mocks.repository);
  mocks.takeAuthRequest.mockResolvedValue(true);
  mocks.auth.signInWithOtp.mockResolvedValue({ error: null });
  mocks.auth.signOut.mockResolvedValue({ error: null });
  mocks.auth.verifyOtp.mockResolvedValue({ data: { user: { id: "user-a", email: "camille@exemple.fr" } }, error: null });
  mocks.repository.invitation.mockResolvedValue({ outcome: "open", display_name: "Camille", email: "camille@exemple.fr" });
  mocks.repository.acceptInvitation.mockResolvedValue({ outcome: "linked" });
  mocks.repository.space.mockResolvedValue({ outcome: "found", ...DEMO_SPACE });
});
afterEach(cleanup);

describe("INF-T16 — entrée de l'espace", () => {
  it("lit l'espace de la personne connectée, jamais d'un identifiant reçu", async () => {
    signedIn();
    expect(await loadPartnerSpace(2)).toEqual({ status: "ready", space: DEMO_SPACE });
    expect(mocks.repository.space).toHaveBeenCalledExactlyOnceWith("user-a", 50, 50);
  });
  it("refuse une session par mot de passe : l'adresse n'est pas prouvée", async () => {
    signedIn([{ method: "password", timestamp: 1 }]);
    expect(await loadPartnerSpace(1)).toEqual({ status: "code_required" });
    expect(mocks.repository.space).not.toHaveBeenCalled();
  });
  it("refuse visiteur, session révoquée, identité discordante", async () => {
    mocks.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    expect(await loadPartnerSpace(1)).toEqual({ status: "visitor" });
    signedIn();
    mocks.auth.getUser.mockResolvedValue({ data: { user: null }, error: { status: 403 } });
    expect(await loadPartnerSpace(1)).toEqual({ status: "visitor" });
    signedIn(undefined, "user-b");
    expect(await loadPartnerSpace(1)).toEqual({ status: "visitor" });
    expect(mocks.repository.space).not.toHaveBeenCalled();
  });
  it("une même réponse pour un compte sans partenariat et un accès retiré ; une panne n'est pas une absence", async () => {
    signedIn();
    mocks.repository.space.mockResolvedValue({ outcome: "none" });
    expect(await loadPartnerSpace(1)).toEqual({ status: "none" });
    mocks.repository.space.mockRejectedValue(new Error("db"));
    expect(await loadPartnerSpace(1)).toEqual({ status: "unavailable" });
  });
});

describe("INF-T16 — connexion et invitation", () => {
  it("répond de même pour une adresse inconnue, sans jamais créer de compte", async () => {
    const known = await partnerSignInAction(START, form({ intent: "send", email: "Camille@Exemple.fr" }));
    mocks.auth.signInWithOtp.mockResolvedValue({ error: { code: "otp_disabled", status: 422 } });
    const unknown = await partnerSignInAction(START, form({ intent: "send", email: "camille@exemple.fr" }));
    expect({ ...unknown, sentAt: 0 }).toEqual({ ...known, sentAt: 0 });
    expect(mocks.auth.signInWithOtp).toHaveBeenLastCalledWith({ email: "camille@exemple.fr", options: { shouldCreateUser: false } });
  });
  it("n'envoie rien pour une adresse invalide ou un programme fermé", async () => {
    expect(await partnerSignInAction(START, form({ intent: "send", email: "x" }))).toMatchObject({ error: "invalid_email" });
    mocks.runtime.mockReturnValue(null);
    expect(await partnerSignInAction(START, form({ intent: "send", email: "a@b.fr" }))).toMatchObject({ error: "failed" });
    expect(mocks.auth.signInWithOtp).not.toHaveBeenCalled();
  });
  it("ouvre l'espace après un code juste, le refuse sinon", async () => {
    await expect(partnerSignInAction(START, form({ intent: "verify", email: "a@b.fr", code: "123 456" }))).rejects.toThrow("NEXT_REDIRECT /partenaire");
    mocks.auth.verifyOtp.mockResolvedValue({ data: { user: null }, error: { code: "otp_expired", status: 403 } });
    expect(await partnerSignInAction(START, form({ intent: "verify", email: "a@b.fr", code: "123456" }))).toMatchObject({ step: "code", error: "invalid_code" });
  });
  it("invitation : le code part à l'adresse de la fiche, quoi que dise le navigateur", async () => {
    await partnerInvitationAction(TOKEN, START, form({ intent: "send", email: "pirate@exemple.fr" }));
    expect(mocks.repository.invitation).toHaveBeenCalledWith(invitationHash(TOKEN));
    expect(mocks.auth.signInWithOtp).toHaveBeenCalledExactlyOnceWith({ email: "camille@exemple.fr", options: { shouldCreateUser: true } });
    await expect(partnerInvitationAction(TOKEN, START, form({ intent: "verify", code: "123456", email: "pirate@exemple.fr" }))).rejects.toThrow("NEXT_REDIRECT /partenaire");
    expect(mocks.auth.signOut).toHaveBeenCalledWith({ scope: "others" });
    expect(mocks.repository.acceptInvitation).toHaveBeenCalledWith(invitationHash(TOKEN), "user-a", "camille@exemple.fr");
  });
  it.each(["used", "expired", "unknown"])("invitation %s : aucun code envoyé, aucun compte créé", async (outcome) => {
    mocks.repository.invitation.mockResolvedValue({ outcome });
    expect(await partnerInvitationAction(TOKEN, START, form({ intent: "send" }))).toMatchObject({ error: "invitation_closed" });
    expect(await partnerInvitationAction("court", START, form({ intent: "send" }))).toMatchObject({ error: "invitation_closed" });
    expect(mocks.auth.signInWithOtp).not.toHaveBeenCalled();
  });
  it("n'ouvre rien si la base refuse le rattachement", async () => {
    mocks.repository.acceptInvitation.mockResolvedValue({ outcome: "account_in_use" });
    expect(await partnerInvitationAction(TOKEN, START, form({ intent: "verify", code: "123456" }))).toMatchObject({ error: "account_in_use" });
    mocks.repository.acceptInvitation.mockResolvedValue({ outcome: "wrong_account" });
    expect(await partnerInvitationAction(TOKEN, START, form({ intent: "verify", code: "123456" }))).toMatchObject({ error: "invitation_closed" });
  });
  // COR-07 : les limites de compte de HERITAGE valent aussi pour les partenaires.
  it.each([
    ["connexion, envoi", "mail", "a@b.fr", () => partnerSignInAction(START, form({ intent: "send", email: "A@b.fr" }))],
    ["connexion, code", "attempt", "a@b.fr", () => partnerSignInAction(START, form({ intent: "verify", email: "a@b.fr", code: "123456" }))],
    ["invitation, envoi", "mail", "camille@exemple.fr", () => partnerInvitationAction(TOKEN, START, form({ intent: "send" }))],
    ["invitation, code", "attempt", "camille@exemple.fr", () => partnerInvitationAction(TOKEN, START, form({ intent: "verify", code: "123456" }))],
  ] as const)("limite atteinte (%s) : rien n'est envoyé ni essayé", async (_name, kind, address, act) => {
    mocks.takeAuthRequest.mockResolvedValue(false);
    expect(await act()).toMatchObject({ step: kind === "mail" ? "email" : "code", error: "rate_limited" });
    expect(mocks.takeAuthRequest.mock.calls).toEqual([[kind, address]]);
    expect(mocks.auth.signInWithOtp).not.toHaveBeenCalled();
    expect(mocks.auth.verifyOtp).not.toHaveBeenCalled();
  });
});

describe("INF-T22 — tableau de bord", () => {
  const show = (space = DEMO_SPACE, page = 1) => render(<PartnerDashboard space={space} link={space.terms ? "https://h.exemple/avec/CAMILLE10" : null} page={page} pageSize={50} />);
  it("répond aux trois questions, avec des noms accessibles", () => {
    show();
    expect(screen.getByRole("button", { name: "Copier votre code" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copier votre lien" })).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Solde à recevoir" })).getByText(/^57,12/)).toBeTruthy();
    expect(screen.getByText(/Le seuil de 50,00.*est atteint/)).toBeTruthy();
    const rows = within(screen.getByRole("region", { name: "Vos ventes" })).getAllByRole("row");
    expect(rows).toHaveLength(1 + DEMO_SPACE.sales.length);
    expect(within(rows[1]!).getByRole("rowheader").textContent).toBe("HP-DEMO-0001");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });
  it("INF-T21 — suspendu ou terminé : code retiré, historique conservé", () => {
    show({ ...DEMO_SPACE, terms: null, partner: { ...DEMO_SPACE.partner, status: "suspended" } });
    expect(screen.getByRole("status").textContent).toContain("suspendu");
    expect(screen.queryByRole("button", { name: "Copier votre code" })).toBeNull();
    expect(screen.getByText("HP-DEMO-0009")).toBeTruthy();
  });
  it("n'invente rien quand il n'y a rien, et n'affiche jamais un solde négatif sans l'expliquer", () => {
    show(DEMO_EMPTY_SPACE);
    expect(screen.getByText(/Aucune vente pour le moment/)).toBeTruthy();
    cleanup();
    const debt = { ...DEMO_SPACE, totals: { ...DEMO_SPACE.totals, balance_cents: -2142 } };
    show(debt);
    expect(screen.getByText(/21,42.*seront déduits de vos prochaines commissions/)).toBeTruthy();
    cleanup();
    show({ ...debt, terms: null, partner: { ...debt.partner, status: "closed" }, settlements: [{ on: "2026-12-30", kind: "waiver", amount_cents: 2142 }] });
    expect(screen.getByText(/21,42.*restent à régulariser/)).toBeTruthy();
    expect(screen.getByText(/abandonnée par HERITAGE, le 30 déc. 2026/)).toBeTruthy();
  });
  it("INF-A02 — chaque commission en attente dit pourquoi, et quand", () => {
    const holds = [null, "refund", "dispute", "anomaly"] as const;
    const base = DEMO_SPACE.sales[0]!;
    show({ ...DEMO_SPACE, sales: [...holds.map((hold, index) => ({ ...base, hold, reference: `HP-${index}` })), { ...base, reference: "HP-9", validates_on: null }] });
    const rows = within(screen.getByRole("region", { name: "Vos ventes" })).getAllByRole("row").slice(1).map((row) => row.textContent);
    for (const [index, text] of ["Validation prévue le 25 janv. 2027", "Remboursement en cours", "Paiement contesté", "Vérification du paiement", "Examen par HERITAGE"].entries()) expect(rows[index]).toContain(text);
  });
  it("INF-A03 — sous le seuil : solde reporté et montant manquant ; en fin de partenariat, dû quel que soit le montant", () => {
    show(DEMO_CARRIED_SPACE);
    expect(screen.getByText(/Il manque 7,16.*reporté au mois suivant/)).toBeTruthy();
    cleanup();
    show({ ...DEMO_CARRIED_SPACE, terms: null, partner: { ...DEMO_CARRIED_SPACE.partner, status: "closed" } });
    expect(screen.getByText(/ce solde vous est dû, quel que soit son montant/)).toBeTruthy();
  });
  it("INF-A01 — les libellés suivent le régime : rien n'est dit « hors TVA » en franchise", () => {
    show();
    expect(document.body.textContent).toMatch(/20 % du montant encaissé/);
    expect(document.body.textContent).not.toMatch(/TVA|hors taxe|TTC/);
    cleanup();
    show({ ...DEMO_SPACE, rules: { ...DEMO_SPACE.rules, vat_basis_points: 2000 }, sales: DEMO_SPACE.sales.map((sale, index) => ({ ...sale, vat_free: index > 0 })) });
    expect(document.body.textContent).toMatch(/20 % du montant encaissé hors TVA/);
    expect(document.body.textContent).toMatch(/TVA éventuelle/);
  });
});
