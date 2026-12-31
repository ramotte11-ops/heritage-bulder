import { describe, expect, it, vi } from "vitest";
import { DEMO_OVERVIEW, DEMO_SHEET, DEMO_SPACE } from "@/app/pilote/partenaires/demo-data";
import { accountingCsv, csvCell } from "./accounting-csv";
import { basisPoints, cents, isDay, readPartner, readSettings, saleIds } from "./admin-input";
import { partnersEnabled, partnersEnvironment, partnersStripeKey } from "./config";
import { discountedTotal, normalizePartnerCode, partnerPath, percentText } from "./offer";
import { referralCode, referralCookieOptions } from "./referral-cookie";

vi.mock("next/navigation", () => ({ unstable_rethrow: () => {} }));
vi.mock("@/lib/supabase/server-client", () => ({ createServerSupabaseClient: vi.fn() }));
const { INVITATION_TOKEN, invitationHash, maskedEmail, openedByMailbox } = await import("./space-session");

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};

describe("INFLUENCE-01 — règles pures", () => {
  it("normalise un code sans jamais en inventer un", () => {
    expect(["camille10", " Camille 10 ", "A-1"].map(normalizePartnerCode)).toEqual(["CAMILLE10", "CAMILLE10", "A-1"]);
    for (const bad of ["", "AB", "-ABC", "ABC-", "ÉMILIE", "A/../B", "A".repeat(25), 12, null, undefined]) expect(normalizePartnerCode(bad)).toBeNull();
    expect(partnerPath("CAMILLE10")).toBe("/avec/CAMILLE10");
  });

  it("119 € moins 10 % font 107,10 €, au centime", () => {
    expect(discountedTotal(11_900, 1000)).toBe(10_710);
    expect(discountedTotal(11_900, 1250)).toBe(10_412);
    expect(discountedTotal(11_900, 10_000)).toBe(0);
    expect([percentText(1000), percentText(1250)]).toEqual(["10", "12,5"]);
  });

  it("lit taux et montants à la française, et refuse le reste", () => {
    expect(["10", "12,5", "12.55 %", "100"].map(basisPoints)).toEqual([1000, 1250, 1255, 10_000]);
    expect(["", "101", "-5", "1e2", "12,345"].map(basisPoints)).toEqual([null, null, null, null, null]);
    expect(["17,85", "1 234,5 €", "0,07", "20"].map(cents)).toEqual([1785, 123_450, 7, 2000]);
    expect(["", "-1", "1,234", "abc"].map(cents)).toEqual([null, null, null, null]);
    expect(["2026-12-31", "31/12/2026", "2026-13-01", null].map(isDay)).toEqual([true, false, false, false]);
  });

  it("n'accepte d'une fiche que ses champs, et dit ce qui manque", () => {
    const valid = { display_name: " Camille ", contact_email: "Camille@Exemple.fr", code: "camille10", discount: "10", commission: "20", status: "active", id: "x" };
    expect(readPartner(form(valid))).toEqual({ display_name: "Camille", contact_email: "camille@exemple.fr", code: "CAMILLE10", discount_basis_points: 1000, commission_basis_points: 2000 });
    for (const [field, value] of [["display_name", ""], ["contact_email", "x"], ["code", "é"], ["discount", "0"], ["commission", "120"], ["profile_url", "javascript:alert(1)"]]) {
      expect(readPartner(form({ ...valid, [field!]: value! }))).toHaveProperty("problem");
    }
  });

  it("garde la validation manuelle quand aucun délai n'est saisi", () => {
    const base = { discount: "10", commission: "20", validation_delay_days: "", referral_days: "90" };
    expect(readSettings(form(base))?.validation_delay_days).toBeNull();
    expect(readSettings(form({ ...base, validation_delay_days: "30" }))?.validation_delay_days).toBe(30);
    for (const bad of [{ validation_delay_days: "366" }, { referral_days: "0" }, { referral_days: "" }, { discount: "x" }]) expect(readSettings(form({ ...base, ...bad }))).toBeNull();
    const selection = new FormData();
    selection.append("saleIds", "00000000-0000-4000-8000-000000000001");
    selection.append("saleIds", "1' or '1'='1");
    expect(saleIds(selection)).toEqual(["00000000-0000-4000-8000-000000000001"]);
  });

  it("reste fermé par défaut, et n'utilise qu'une clé du même environnement", () => {
    const open = { HERITAGE_PARTNERS: "enabled", HERITAGE_COMMERCE_ENVIRONMENT: "test", STRIPE_RESTRICTED_KEY: "rk_test_UnitOnly000000" };
    expect([partnersEnabled({}), partnersEnabled({ HERITAGE_PARTNERS: "true" }), partnersEnabled(open)]).toEqual([false, false, true]);
    expect([partnersEnvironment(open), partnersEnvironment({ HERITAGE_COMMERCE_ENVIRONMENT: "test" }), partnersEnvironment({ ...open, HERITAGE_COMMERCE_ENVIRONMENT: "x" })]).toEqual(["test", null, null]);
    expect(partnersStripeKey(open)).toBe("rk_test_UnitOnly000000");
    expect(partnersStripeKey({ ...open, STRIPE_RESTRICTED_KEY: "rk_live_UnitOnly000000" })).toBeNull();
    expect(partnersStripeKey({ ...open, STRIPE_RESTRICTED_KEY: "sk_test_UnitOnly000000" })).toBeNull();
  });

  it("le cookie du lien ne porte que le code, illisible par la page et borné", () => {
    expect(referralCookieOptions(true)).toEqual({ httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 2_592_000 });
    expect([referralCode("camille10"), referralCode("<script>")]).toEqual(["CAMILLE10", null]);
  });
});

describe("INFLUENCE-01 — accès partenaire", () => {
  it("n'admet qu'une session ouverte par un code reçu par courriel", () => {
    expect(openedByMailbox([{ method: "otp", timestamp: 1 }])).toBe(true);
    expect(openedByMailbox([{ method: "password", timestamp: 1 }, { method: "magiclink", timestamp: 2 }])).toBe(true);
    for (const amr of [undefined, null, [], "otp", ["otp"], [{ method: "password" }], [{ method: "totp" }], [{ method: "oauth" }], [null]]) expect(openedByMailbox(amr)).toBe(false);
  });
  it("ne conserve d'une invitation que son empreinte, et masque l'adresse", () => {
    const token = Buffer.alloc(32, 7).toString("base64url");
    expect(INVITATION_TOKEN.test(token)).toBe(true);
    expect(invitationHash(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(invitationHash(token)).not.toContain(token);
    expect([maskedEmail("camille@exemple.fr"), maskedEmail("a@b.fr")]).toEqual(["ca•••••@exemple.fr", "a•••••@b.fr"]);
  });
});

describe("INFLUENCE-01 — export comptable", () => {
  it("neutralise les formules et protège les séparateurs", () => {
    expect(["=1+1", "+33", "-A", "@x", 'a;"b"', "simple"].map(csvCell)).toEqual(["'=1+1", "'+33", "'-A", "'@x", '"a;""b"""', "simple"]);
    expect(csvCell(null)).toBe("");
  });
  it("garde les montants négatifs numériques, avec virgule et marque UTF-8", () => {
    const csv = accountingCsv({
      entries: [{ on: "2026-12-15", partner: "Camille; Exemple", legal_name: null, reference: "HH-1", sold_on: "2026-11-18", kind: "regularisation", collected_cents: 10_710, net_gross_cents: 0,
        net_excl_tax_cents: 0, vat_source: "declared", vat_basis_points: 2000, commission_basis_points: 2000, amount_cents: -1785, payout_reference: null, paid_on: null }],
      payouts: [{ paid_on: "2026-11-30", partner: "Camille", legal_name: null, reference: "VIR-1", amount_cents: 3570, cancelled_on: "2026-12-01", cancel_reason: "doublon" }],
    });
    expect(csv.startsWith("\uFEFFNature;")).toBe(true);
    const [, regularisation, payout] = csv.trimEnd().split("\r\n");
    expect(regularisation).toContain('Régularisation;2026-12-15;"Camille; Exemple";;HH-1;2026-11-18;107,10;0,00;0,00;Régime déclaré');
    expect(regularisation).toContain(";-17,85;");
    expect(payout).toContain("Versement annulé;2026-11-30");
    expect(payout).toContain(";0,00;VIR-1;");
  });
});

describe("INFLUENCE-01 — jeu de démonstration", () => {
  it("est cohérent au centime et se déclare fictif", () => {
    const { totals, sales, payable } = DEMO_SHEET;
    const sum = (status: string) => sales.filter((sale) => sale.status === status).reduce((total, sale) => total + sale.due_cents, 0);
    expect([totals.pending_cents, totals.validated_cents, -totals.deduction_cents]).toEqual([sum("pending"), sum("validated"), sum("regularisation")]);
    expect(totals.balance_cents).toBe(payable.reduce((total, { due_cents }) => total + due_cents, 0));
    expect(totals.balance_cents).toBe(totals.validated_cents - totals.deduction_cents);
    expect(totals.paid_cents).toBe(DEMO_SPACE.payouts.reduce((total, { amount_cents }) => total + amount_cents, 0));
    expect(totals.revenue_cents).toBe(sales.reduce((total, { collected_cents, refunded_cents }) => total + collected_cents - refunded_cents, 0));
    for (const sale of sales) {
      expect(sale.commission_cents).toBe(sale.entries.reduce((total, { amount_cents }) => total + amount_cents, 0));
      expect(sale.commission_cents).toBe(Math.round(sale.eligible_cents * 0.2));
      expect(sale.reference).toContain("DEMO");
    }
    expect(DEMO_OVERVIEW.totals.balance_cents).toBe(totals.balance_cents);
  });
});
