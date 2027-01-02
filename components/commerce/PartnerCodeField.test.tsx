// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FamilyStartResult, PartnerCodeActions, PresentedQuote } from "@/lib/commerce/family/family-commerce-types";
import type { CompleteOfferPrice, PreviewOfferChoice } from "@/lib/memorial/publication-preview-types";
import { CompleteOfferPage } from "./CompleteOfferPage";

/** INFLUENCE-01 — la famille, face à un code : le total montré est celui qui part au serveur. */
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "", className: "" });
  return { Allura: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font, Playfair_Display: font, Inter: font };
});
afterEach(cleanup);

const PRICE: CompleteOfferPrice = { version: "pv:fictive-119", amountMinor: 11_900, currency: "EUR", taxIncluded: true, payment: "one_time" };
const APPLIED = { code: "CAMILLE10", displayName: "Camille", discountBasisPoints: 1000 };
const start = vi.fn<(presented: PresentedQuote | null) => Promise<FamilyStartResult>>();
function show(partner: CompleteOfferPrice["partner"], actions?: Partial<PartnerCodeActions>) {
  start.mockReset().mockResolvedValue({ kind: "pending" });
  const partnerCode: PartnerCodeActions = { apply: vi.fn(async () => ({ kind: "applied" as const, partner: APPLIED })), remove: vi.fn(async () => ({ kind: "removed" as const })), ...actions };
  const complete: PreviewOfferChoice["complete"] = { price: partner === undefined ? PRICE : { ...PRICE, partner }, galleryTarget: 500, maxVideos: 6, maxVideoMinutes: 20, acquisition: "checkout" };
  render(<CompleteOfferPage language="fr" ambiance="light" complete={complete} start={start} partnerCode={partnerCode} neverPublished withdrawn={false} spaceHref="/owner" />);
  return partnerCode;
}
const click = (name: string | RegExp) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
async function type(code: string) {
  await click("Vous avez un code partenaire ?");
  fireEvent.change(screen.getByLabelText("Code partenaire"), { target: { value: code } });
  await click("Appliquer");
}

describe("PartnerCodeField", () => {
  it("programme fermé : l'écran et le départ sont ceux d'avant", async () => {
    show(undefined);
    expect(screen.queryByRole("button", { name: /code/i })).toBeNull();
    await click(/Choisir/);
    expect(start).toHaveBeenCalledExactlyOnceWith({ version: PRICE.version, amountMinor: 11_900 });
  });
  it("INF-T02 — le code saisi montre l'ancien et le nouveau prix, puis part avec le total montré", async () => {
    show(null);
    await type("camille10");
    expect(screen.getByRole("status").textContent).toContain("10 % de remise");
    expect(document.querySelector("s")?.textContent).toMatch(/119/);
    expect(document.body.textContent).toMatch(/107,10/);
    await click(/Choisir/);
    expect(start).toHaveBeenCalledExactlyOnceWith({ version: PRICE.version, amountMinor: 11_900, partner: { code: "CAMILLE10", totalMinor: 10_710 } });
  });
  it("INF-T04 — un code refusé est dit, relié au champ, sans perdre la saisie ni l'offre", async () => {
    show(null, { apply: async () => ({ kind: "unavailable" }) });
    await type("FAUX");
    const field = screen.getByLabelText<HTMLInputElement>("Code partenaire");
    expect([field.value, field.getAttribute("aria-invalid")]).toEqual(["FAUX", "true"]);
    expect(document.getElementById(field.getAttribute("aria-describedby")!)?.getAttribute("role")).toBe("alert");
    await click(/Choisir/);
    expect(start.mock.calls[0]![0]).not.toHaveProperty("partner");
  });
  it("INF-T06 — venu par un lien, la famille peut retirer ce code et en confirmer un autre", async () => {
    const actions = show({ ...APPLIED, totalMinor: 10_710 }, { apply: vi.fn(async () => ({ kind: "applied" as const, partner: { code: "NOE15", displayName: "Noé", discountBasisPoints: 1500 } })) });
    await click("Retirer ce code");
    expect(actions.remove).toHaveBeenCalledOnce();
    expect(document.querySelector("s")).toBeNull();
    fireEvent.change(screen.getByLabelText("Code partenaire"), { target: { value: "NOE15" } });
    await click("Appliquer");
    await click(/Choisir/);
    expect(start).toHaveBeenLastCalledWith(expect.objectContaining({ partner: { code: "NOE15", totalMinor: 10_115 } }));
  });
  it("INF-T04 — code fermé entre l'affichage et le clic : plein tarif montré, rien n'est engagé sans nouvelle confirmation", async () => {
    show({ ...APPLIED, totalMinor: 10_710 });
    start.mockResolvedValueOnce({ kind: "code_unavailable" });
    await click(/Choisir/);
    expect(document.body.textContent).toMatch(/Rien n’a été engagé : le tarif est de 119/);
    expect(document.querySelector("s")).toBeNull();
    await click(/Choisir/);
    expect(start).toHaveBeenLastCalledWith({ version: PRICE.version, amountMinor: 11_900 });
  });
});
