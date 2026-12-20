import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { capacityAlerts, CHAIN_RANKS_PER_EPOCH, daysBeforeExhaustion } from "./hh1-capacity";

// Arbitrage 5 — surveillance de la consommation : alertes anticipées, rien
// n'est rechargé ni engagé automatiquement.

describe("Arbitrage 5 — alertes de consommation", () => {
  it("sous 50 % : aucune alerte ; puis info, warning, critical au plus haut seuil franchi", () => {
    expect(capacityAlerts({ netlifyCredits: 100 }, { netlifyCredits: 1_000 })).toEqual([]);
    expect(capacityAlerts({ netlifyCredits: 500 }, { netlifyCredits: 1_000 })[0].level).toBe("info");
    expect(capacityAlerts({ netlifyCredits: 850 }, { netlifyCredits: 1_000 })[0].level).toBe("warning");
    expect(capacityAlerts({ netlifyCredits: 960 }, { netlifyCredits: 1_000 })[0]).toMatchObject({ level: "critical",
      message: "crédits Netlify du mois : 96 % du forfait en vigueur" });
  });

  it("quota inconnu : alerte critique, on ne surveille jamais à l'aveugle", () => {
    expect(capacityAlerts({ supabaseStorageBytes: 10 }, {})).toEqual([expect.objectContaining({ level: "critical",
      resource: "supabaseStorageBytes" })]);
  });

  it("la chaîne d'une époque est surveillée contre le plafond de vérification : rotation anticipée", () => {
    expect(CHAIN_RANKS_PER_EPOCH).toBe(100_000);
    expect(readFileSync("lib/entitlement/hh1-continuity.ts", "utf8")).toContain(`const PROBE_LIMIT = 100_000;`);
    expect(capacityAlerts({ chainRanks: 80_000 }, {})[0]).toMatchObject({ resource: "chainRanks", level: "warning" });
  });

  it("le forfait qui évolue ne change que les quotas : mêmes usages, plus d'alerte", () => {
    const usage = { netlifyCredits: 900, supabaseDatabaseBytes: 7e9 };
    expect(capacityAlerts(usage, { netlifyCredits: 1_000, supabaseDatabaseBytes: 8e9 })).toHaveLength(2);
    expect(capacityAlerts(usage, { netlifyCredits: 5_000, supabaseDatabaseBytes: 1e11 })).toEqual([]);
  });

  it("projection d'épuisement au rythme observé", () => {
    expect(daysBeforeExhaustion(600, 1_000, 20)).toBe(20);
    expect(daysBeforeExhaustion(1_200, 1_000, 20)).toBe(0);
    expect(daysBeforeExhaustion(10, 1_000, 0)).toBeNull();
  });

  it("aucune recharge ni aucun engagement : le module n'émet aucun appel réseau et n'écrit rien", () => {
    const source = readFileSync("lib/entitlement/hh1-capacity.ts", "utf8");
    expect(source).not.toMatch(/fetch\(|import .*from|\.set\(|rpc\(/);
  });
});
