// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_DEBT_SHEET, DEMO_DRAFT_SHEET, DEMO_OVERVIEW, DEMO_SETTINGS, DEMO_SHEET, DEMO_UNCONFIRMED_SETTINGS } from "@/app/pilote/partenaires/demo-data";
import type { PartnerActionResult } from "./action-state";
import { PartnerSettingsView, PartnersOverviewView, PartnerSheetView, type PartnerActions } from "./PartnerViews";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("./actions", () => ({}));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const stub = () => vi.fn<(form: FormData) => Promise<PartnerActionResult>>(async () => ({ status: "done", message: "Fait." }));
function sheet(over: Partial<typeof DEMO_SHEET> = {}, settings = DEMO_SETTINGS) {
  const names = ["savePartnerAction", "verifyBusinessAction", "openPayoutsAction", "settleDebtAction", "activatePartnerAction", "stopPartnerAction", "invitePartnerAction", "revokeAccessAction", "decideSalesAction", "recordPayoutAction", "cancelPayoutAction", "saveSettingsAction", "confirmVatAction", "reconcileAction"] as const;
  const actions = Object.fromEntries(names.map((name) => [name, stub()])) as Record<(typeof names)[number], ReturnType<typeof stub>>;
  render(<PartnerSheetView sheet={{ ...DEMO_SHEET, ...over }} settings={settings} today="2026-12-31" site="https://h.exemple" page={1} pageSize={50} actions={actions as unknown as PartnerActions} />);
  return actions;
}
const click = (name: string | RegExp) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
const sent = (action: ReturnType<typeof stub>, call = 0) => action.mock.calls[call]![0];

describe("INFLUENCE-01 — administration", () => {
  it("INF-T18 — le montant suit la sélection ; une réponse perdue rejoue la même demande", async () => {
    const { recordPayoutAction } = sheet();
    // Sans une vente, le solde passe sous le seuil : plus rien à enregistrer.
    fireEvent.click(screen.getByRole("checkbox", { name: /HP-DEMO-0004, /, checked: true }));
    expect(screen.queryByLabelText("Montant viré (€)")).toBeNull();
    expect(document.body.textContent).toMatch(/Versement possible à partir de 50,00.*Il manque 14,30/);
    fireEvent.click(screen.getByRole("checkbox", { name: /HP-DEMO-0004, /, checked: false }));
    expect(screen.getByLabelText<HTMLInputElement>("Montant viré (€)").value).toBe("57,12");
    // Une déduction ne se décoche pas ; le dernier virement connu est à comparer au relevé.
    expect(screen.queryByRole("checkbox", { name: /HP-DEMO-0007, / })).toBeNull();
    const statement = screen.getByRole<HTMLInputElement>("checkbox", { name: /le dernier virement à ce partenaire est bien celui de 64,26/ });
    expect(statement.required).toBe(true);
    fireEvent.click(statement);
    fireEvent.change(screen.getByLabelText("Référence ou justificatif"), { target: { value: "VIR-12" } });
    recordPayoutAction.mockRejectedValueOnce(new Error("socket"));
    await click("Enregistrer ce versement");
    expect(screen.getByRole("alert").textContent).toContain("Rechargez la page");
    await click("Enregistrer ce versement");
    expect(sent(recordPayoutAction, 1).get("requestId")).toBe(sent(recordPayoutAction, 0).get("requestId"));
    expect(sent(recordPayoutAction, 1).getAll("saleIds")).toHaveLength(4);
    expect(sent(recordPayoutAction, 1).get("statement")).toBe("yes");
    fireEvent.click(screen.getByRole("checkbox", { name: /mon relevé bancaire/, checked: false }));
    await click("Enregistrer ce versement");
    expect(sent(recordPayoutAction, 2).get("requestId")).not.toBe(sent(recordPayoutAction, 1).get("requestId"));
  });

  it("demande le code de double authentification sans perdre la saisie", async () => {
    const { savePartnerAction } = sheet();
    savePartnerAction.mockResolvedValueOnce({ status: "code", message: "Saisissez le code." });
    fireEvent.change(screen.getByLabelText("Nom affiché"), { target: { value: "Camille B." } });
    await click("Enregistrer la fiche");
    fireEvent.change(screen.getByLabelText("Code de double authentification"), { target: { value: "123456" } });
    await click("Enregistrer la fiche");
    expect([sent(savePartnerAction, 1).get("totp"), sent(savePartnerAction, 1).get("display_name")]).toEqual(["123456", "Camille B."]);
    expect(screen.queryByLabelText("Code de double authentification")).toBeNull();
  });

  it("envoie la décision du bouton utilisé, sur la seule sélection", async () => {
    const { decideSalesAction, stopPartnerAction } = sheet();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Valider la sélection" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "HP-DEMO-0001" }));
    // Motif exigé : la validation ordinaire est automatique, celle-ci est une exception.
    await click("Valider la sélection");
    expect(decideSalesAction).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Motif de cette décision"), { target: { value: "examen" } });
    await click("Valider la sélection");
    expect([sent(decideSalesAction).get("decision"), sent(decideSalesAction).getAll("saleIds")]).toEqual(["validate", [DEMO_SHEET.sales[0]!.sale_id]]);
    // Sans motif, rien ne part ; avec, le bouton utilisé décide.
    await click("Suspendre");
    expect(stopPartnerAction).not.toHaveBeenCalled();
    fireEvent.change(screen.getAllByLabelText("Motif").at(-1)!, { target: { value: "pause" } });
    await click("Suspendre");
    expect(sent(stopPartnerAction).get("status")).toBe("suspended");
  });

  it("montre l'invitation une fois, à copier", async () => {
    const { invitePartnerAction } = sheet({ partner: { ...DEMO_SHEET.partner, has_access: false, access_linked_at: null } });
    invitePartnerAction.mockResolvedValueOnce({ status: "done", message: "Invitation prête.", copy: "Bonjour" });
    await click("Préparer l’invitation");
    expect(screen.getByLabelText<HTMLTextAreaElement>("Message à transmettre").value).toBe("Bonjour");
    expect(screen.getByRole("button", { name: "Copier l’invitation" })).toBeTruthy();
  });

  it("partenariat terminé : plus aucune action, l'historique reste", () => {
    sheet({ partner: { ...DEMO_SHEET.partner, status: "closed", has_access: false }, terms: [{ ...DEMO_SHEET.terms[0]!, state: "retired" }] });
    for (const name of ["Suspendre", "Terminer définitivement", "Enregistrer la fiche", "Préparer l’invitation", "Activer ce code"]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.getAllByText("HP-DEMO-0001")).toHaveLength(1);
  });

  it("signale ce qui bloque : TVA non déclarée, ventes à reprendre, codes à fermer", () => {
    render(<PartnersOverviewView overview={{ ...DEMO_OVERVIEW, to_reconcile: 2, codes_to_close: 1 }} settings={{ ...DEMO_SETTINGS, vat_regimes: [] }} today="2026-12-31" actions={{ reconcileAction: stub() } as unknown as PartnerActions} />);
    expect(document.body.textContent).toMatch(/Activation des partenaires verrouillée/);
    expect(document.body.textContent).toMatch(/franchise en base de TVA.*pas encore confirmée/);
    expect(document.body.textContent).toMatch(/2 ventes attendent/);
    expect(document.body.textContent).toMatch(/1 ancien code reste à fermer/);
  });

  it("INF-A03 — « À rémunérer » : au seuil ou en fin de partenariat ; le reste est reporté ou à récupérer", () => {
    render(<PartnersOverviewView overview={DEMO_OVERVIEW} settings={DEMO_SETTINGS} today="2026-12-31" actions={{ reconcileAction: stub() } as unknown as PartnerActions} />);
    const due = within(screen.getByRole("region", { name: "À rémunérer" }));
    expect(due.getAllByRole("listitem").map((item) => item.textContent)).toEqual([expect.stringMatching(/57,12.*Camille Exemple.*seuil de 50,00.*30 nov. 2026/), expect.stringMatching(/21,42.*Noé Fictif.*règlement final/)]);
    expect(due.getByText(/Reportés/).textContent).toMatch(/Louis Fictif \(42,84/);
    expect(due.getByText(/Soldes négatifs/).textContent).toMatch(/Inès Fictive \(-21,42/);
    expect(due.getByText(/à virer, une fois par mois/).textContent).toMatch(/78,54/);
    expect(screen.queryByText("Versements suspendus")).toBeNull();
  });

  it("INF-R — reprise non rapprochée : versement impossible, ressaisie possible, ouverture après confirmation", async () => {
    const { recordPayoutAction } = sheet({ unsettled: DEMO_SHEET.payable }, { ...DEMO_SETTINGS, payouts_open: false });
    expect(screen.queryByRole("button", { name: "Enregistrer ce versement" })).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Ressaisir ce virement" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: /HP-DEMO-0004, /, checked: false }));
    fireEvent.change(screen.getByLabelText("Montant viré (€)"), { target: { value: "21,42" } });
    fireEvent.change(screen.getByLabelText("Date du virement"), { target: { value: "2026-12-30" } });
    fireEvent.change(screen.getByLabelText("Référence ou justificatif"), { target: { value: "VIR-9" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /figure sur mon relevé bancaire/ }));
    await click("Ressaisir ce virement");
    expect([sent(recordPayoutAction).get("recovered"), sent(recordPayoutAction).getAll("saleIds"), sent(recordPayoutAction).get("amount")]).toEqual(["yes", [DEMO_SHEET.sales[3]!.sale_id], "21,42"]);
    cleanup();
    const openPayoutsAction = stub();
    render(<PartnersOverviewView overview={DEMO_OVERVIEW} settings={DEMO_UNCONFIRMED_SETTINGS} today="2026-12-31" actions={{ reconcileAction: stub(), openPayoutsAction } as unknown as PartnerActions} />);
    await click("Confirmer et ouvrir les versements");
    expect(openPayoutsAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: /Tous les virements/ }));
    fireEvent.change(screen.getByLabelText("Ce que vous avez comparé"), { target: { value: "Relevé" } });
    await click("Confirmer et ouvrir les versements");
    expect(openPayoutsAction).toHaveBeenCalledOnce();
  });

  it("INF-A04/A01 — activation verrouillée tant qu'il manque la vérification ou la confirmation fiscale", async () => {
    const { verifyBusinessAction } = sheet(DEMO_DRAFT_SHEET, DEMO_UNCONFIRMED_SETTINGS);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Activer ce code" }).disabled).toBe(true);
    expect(screen.getByRole("link", { name: /vérifier l’identité professionnelle/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /confirmation fiscale de HERITAGE/ })).toBeTruthy();
    const directory = screen.getByRole("link", { name: /Annuaire des Entreprises/ });
    expect([directory.getAttribute("href"), directory.getAttribute("rel")]).toEqual(["https://annuaire-entreprises.data.gouv.fr/etablissement/00000000000000", "noopener noreferrer"]);
    await click("Confirmer la vérification");
    expect(verifyBusinessAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: /L’activité est déclarée/ }));
    await click("Confirmer la vérification");
    expect(sent(verifyBusinessAction).get("checked")).toBe("yes");
    cleanup();
    sheet({ ...DEMO_DRAFT_SHEET, partner: { ...DEMO_DRAFT_SHEET.partner, business_verified_at: "2026-12-30T10:00:00Z", business_evidence: "Annuaire" } });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Activer ce code" }).disabled).toBe(false);
  });

  it("INF-A05 — solde négatif : deux actions motivées, montant affiché envoyé tel quel", async () => {
    const { settleDebtAction } = sheet(DEMO_DEBT_SHEET);
    const card = within(screen.getByRole("region", { name: /Solde négatif : 21,42/ }));
    await act(async () => { fireEvent.click(card.getByRole("button", { name: "Renoncer à cette somme" })); });
    expect(settleDebtAction).not.toHaveBeenCalled();
    fireEvent.change(card.getByLabelText(/Motif/), { target: { value: "Geste exceptionnel" } });
    await act(async () => { fireEvent.click(card.getByRole("button", { name: "Renoncer à cette somme" })); });
    expect([sent(settleDebtAction).get("kind"), sent(settleDebtAction).get("amount"), sent(settleDebtAction).get("reason")]).toEqual(["waiver", "21.42", "Geste exceptionnel"]);
  });

  it("INF-A01 — les réglages disent « envisagé, non confirmé », puis l'historique des confirmations", () => {
    render(<PartnerSettingsView settings={DEMO_UNCONFIRMED_SETTINGS} actions={{} as PartnerActions} />);
    expect(document.body.textContent).toMatch(/Régime envisagé : franchise en base.*Il n’est pas confirmé/);
    expect(screen.getByLabelText<HTMLInputElement>("Versement à partir de (€)").value).toBe("50,00");
    cleanup();
    render(<PartnerSettingsView settings={DEMO_SETTINGS} actions={{} as PartnerActions} />);
    expect(document.body.textContent).toMatch(/Franchise en base, appliquée depuis le.*Confirmée le 28 sept. 2026/);
  });
});
