// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_OVERVIEW, DEMO_SETTINGS, DEMO_SHEET } from "@/app/pilote/partenaires/demo-data";
import type { PartnerActionResult } from "./action-state";
import { PartnersOverviewView, PartnerSheetView, type PartnerActions } from "./PartnerViews";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("./actions", () => ({}));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const stub = () => vi.fn<(form: FormData) => Promise<PartnerActionResult>>(async () => ({ status: "done", message: "Fait." }));
function sheet(over: Partial<typeof DEMO_SHEET> = {}) {
  const names = ["savePartnerAction", "activatePartnerAction", "stopPartnerAction", "invitePartnerAction", "revokeAccessAction", "decideSalesAction", "recordPayoutAction", "cancelPayoutAction", "saveSettingsAction", "declareVatAction", "reconcileAction"] as const;
  const actions = Object.fromEntries(names.map((name) => [name, stub()])) as Record<(typeof names)[number], ReturnType<typeof stub>>;
  render(<PartnerSheetView sheet={{ ...DEMO_SHEET, ...over }} settings={DEMO_SETTINGS} today="2026-12-31" site="https://h.exemple" page={1} pageSize={50} actions={actions as unknown as PartnerActions} />);
  return actions;
}
const click = (name: string | RegExp) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
const sent = (action: ReturnType<typeof stub>, call = 0) => action.mock.calls[call]![0];

describe("INFLUENCE-01 — administration", () => {
  it("INF-T18 — le montant suit la sélection ; une réponse perdue rejoue la même demande", async () => {
    const { recordPayoutAction } = sheet();
    fireEvent.click(screen.getByRole("checkbox", { name: /HP-DEMO-0004, /, checked: true }));
    fireEvent.click(screen.getByRole("checkbox", { name: /HP-DEMO-0004, /, checked: false }));
    expect(screen.getByLabelText<HTMLInputElement>("Montant viré (€)").value).toBe("11,90");
    fireEvent.change(screen.getByLabelText("Référence ou justificatif"), { target: { value: "VIR-12" } });
    recordPayoutAction.mockRejectedValueOnce(new Error("socket"));
    await click("Enregistrer ce versement");
    expect(screen.getByRole("alert").textContent).toContain("Rechargez la page");
    await click("Enregistrer ce versement");
    expect(sent(recordPayoutAction, 1).get("requestId")).toBe(sent(recordPayoutAction, 0).get("requestId"));
    expect(sent(recordPayoutAction, 1).getAll("saleIds")).toHaveLength(3);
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
    expect(document.body.textContent).toMatch(/déclarez votre régime de TVA/);
    expect(document.body.textContent).toMatch(/2 ventes attendent/);
    expect(document.body.textContent).toMatch(/1 ancien code reste à fermer/);
  });
});
