import { describe, expect, it, vi } from "vitest";
import { DEMO_CARRIED_SPACE, DEMO_OVERVIEW, DEMO_SHEET, DEMO_SPACE } from "@/app/pilote/partenaires/demo-data";
import { accountingCsv, csvCell } from "./accounting-csv";
import { basisPoints, cents, isDay, readPartner, readSettings, readSiret, saleIds } from "./admin-input";
import { partnersEnabled, partnersEnvironment, partnersStripeKey } from "./config";
import { discountedTotal, normalizePartnerCode, partnerPath, percentText } from "./offer";
import { readReferral, referralCookieOptions, referralValue } from "./referral-cookie";

vi.mock("next/navigation", () => ({ unstable_rethrow: () => {} }));
vi.mock("@/lib/supabase/server-client", () => ({ createServerSupabaseClient: vi.fn() }));
const { partnerRecoveryRef, reconcilePartnerSales } = await import("./runtime");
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
    const valid = { display_name: " Camille ", contact_email: "Camille@Exemple.fr", code: "camille10", discount: "10", commission: "20", status: "active", id: "x", established_in_france: "yes" };
    expect(readPartner(form(valid))).toEqual({ display_name: "Camille", contact_email: "camille@exemple.fr", code: "CAMILLE10", discount_basis_points: 1000, commission_basis_points: 2000, established_in_france: true });
    for (const [field, value] of [["display_name", ""], ["contact_email", "x"], ["code", "é"], ["discount", "0"], ["commission", "120"], ["profile_url", "javascript:alert(1)"], ["business_id", "732 829 320 00075"]]) {
      expect(readPartner(form({ ...valid, [field!]: value! }))).toHaveProperty("problem");
    }
  });

  it("INF-A04 — contrôle la clé d'un SIRET, sans l'exiger d'une entreprise étrangère", () => {
    expect(["732 829 320 00074", "73282932000075", "7328293200007", "35600000000048", "35600000049837", "abc"].map(readSiret)).toEqual(["73282932000074", null, null, "35600000000048", "35600000049837", null]);
    const abroad = { display_name: "Ana", contact_email: "ana@exemple.es", code: "ANA10", discount: "10", commission: "20", business_id: "ESX1234567X" };
    expect(readPartner(form(abroad))).toMatchObject({ established_in_france: false, business_id: "ESX1234567X" });
  });

  it("garde la validation manuelle quand aucun délai n'est saisi, et borne le seuil", () => {
    const base = { discount: "10", commission: "20", validation_delay_days: "", referral_days: "90", payout_threshold: "50" };
    expect(readSettings(form(base))?.payout_threshold_cents).toBe(5000);
    expect(readSettings(form(base))?.validation_delay_days).toBeNull();
    expect(readSettings(form({ ...base, validation_delay_days: "30" }))?.validation_delay_days).toBe(30);
    for (const bad of [{ validation_delay_days: "366" }, { referral_days: "0" }, { referral_days: "" }, { discount: "x" }, { payout_threshold: "" }, { payout_threshold: "1000,01" }]) expect(readSettings(form({ ...base, ...bad }))).toBeNull();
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

  it("INF-A06 — le cookie du lien ne porte que le code et son dernier jour, 90 jours, illisible par la page", () => {
    expect(referralCookieOptions(true, 90)).toEqual({ httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 7_776_000 });
    expect(referralValue("CAMILLE10", 90, Date.parse("2026-12-31T23:30:00Z"))).toBe("CAMILLE10.2027-04-01");
    expect(readReferral("CAMILLE10.2027-03-31")).toEqual({ code: "CAMILLE10", until: "2027-03-31" });
    for (const bad of ["CAMILLE10", "<script>.2027-03-31", "CAMILLE10.2027-13-31", "CAMILLE10.2027-03-31.x", "", null, undefined]) expect(readReferral(bad)).toBeNull();
  });

  it("INF-R — la reprise est identifiée hors de la base : un nouvel incident, un nouvel identifiant, sans rien révéler", () => {
    const env = { HERITAGE_RECOVERY_INCIDENT: "11111111-1111-4111-8111-111111111111", NEXT_PUBLIC_SUPABASE_URL: "https://a.exemple" };
    const refs = [partnerRecoveryRef(env), partnerRecoveryRef({ ...env, HERITAGE_RECOVERY_INCIDENT: "22222222-2222-4222-8222-222222222222" }), partnerRecoveryRef({ ...env, NEXT_PUBLIC_SUPABASE_URL: "https://b.exemple" }), partnerRecoveryRef({})];
    expect(new Set(refs).size).toBe(4);
    for (const ref of refs) expect(ref).toMatch(/^[0-9a-f]{32}$/);
    expect(partnerRecoveryRef(env)).toBe(refs[0]);
  });

  it("INF-A02 — le rapprochement garde ce qui est fait et dit s'il reste des pages", async () => {
    const page = (next: string | null) => ({ examined: 200, recorded: 0, failed: 0, validated: 2, next });
    const reconcile = vi.fn().mockResolvedValueOnce(page("a")).mockResolvedValueOnce(page("b"));
    let clock = 0;
    const result = await reconcilePartnerSales({ reconcile } as never, 15, "due", () => (clock += 10));
    expect(result).toEqual({ examined: 400, recorded: 0, failed: 0, validated: 4, complete: false });
    expect(reconcile.mock.calls).toEqual([[null, 200, "due"], ["a", 200, "due"]]);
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
      entries: [{ on: "2026-12-15", partner: "Camille; Exemple", legal_name: null, business_id: "73282932000074", reference: "HH-1", sold_on: "2026-11-18", kind: "regularisation", collected_cents: 10_710, net_gross_cents: 0,
        net_excl_tax_cents: 0, vat_source: "declared", vat_basis_points: 2000, commission_basis_points: 2000, amount_cents: -1785, payout_reference: null, paid_on: null },
      { on: "2026-12-16", partner: "Camille", legal_name: null, business_id: null, reference: "HH-2", sold_on: "2026-12-01", kind: "waiver", collected_cents: 10_710, net_gross_cents: 10_710,
        net_excl_tax_cents: 10_710, vat_source: "declared", vat_basis_points: 0, commission_basis_points: 2000, amount_cents: 2142, payout_reference: null, paid_on: null }],
      payouts: [{ paid_on: "2026-11-30", partner: "Camille", legal_name: null, business_id: null, recovered: false, reference: "VIR-1", amount_cents: 3570, cancelled_on: "2026-12-01", cancel_reason: "doublon" }],
    });
    expect(csv.startsWith("\uFEFFNature;")).toBe(true);
    const [, regularisation, waiver, payout] = csv.trimEnd().split("\r\n");
    expect(regularisation).toContain('Régularisation;15/12/2026;"Camille; Exemple";;73282932000074;HH-1;18/11/2026;107,10;0,00;0,00;TVA au taux de 20');
    expect(regularisation).toContain(";-17,85;");
    expect(waiver).toContain("Renonciation;16/12/2026");
    expect(waiver).toContain(";107,10;107,10;107,10;Franchise en base, TVA non applicable;");
    expect(payout).toContain("Versement annulé;30/11/2026");
    expect(payout).toContain("Annulé le 01/12/2026 : doublon");
    // Même nombre de colonnes partout : le fichier s'ouvre aligné.
    for (const line of csv.trimEnd().split("\r\n")) expect(line.replace(/"[^"]*"/g, "").split(";")).toHaveLength(15);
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
      expect(sale.vat_basis_points).toBe(0);
      expect(sale.commission_cents).toBe(sale.entries.reduce((total, { amount_cents }) => total + amount_cents, 0));
      expect(sale.commission_cents).toBe(Math.round(sale.eligible_cents * 0.2));
      expect(sale.reference).toContain("DEMO");
    }
    expect([sales[0]!.collected_cents, sales[0]!.commission_cents, sales[0]!.collected_cents - sales[0]!.commission_cents]).toEqual([10_710, 2_142, 8_568]);
    expect(DEMO_OVERVIEW.totals.balance_cents).toBe(DEMO_OVERVIEW.partners.reduce((total, partner) => total + partner.totals.balance_cents, 0));
    expect(DEMO_CARRIED_SPACE.totals.balance_cents).toBeLessThan(DEMO_CARRIED_SPACE.rules.payout_threshold_cents);
  });
});
