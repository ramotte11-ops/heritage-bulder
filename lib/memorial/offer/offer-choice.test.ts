import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { OwnerFreePublicationStatus } from "@/lib/adapters/owner-free-publication-status-repository";
import {
  COMPLETE_OFFER_GALLERY_TARGET,
  describeFreeUnavailable,
  describeOfferChoice,
  freeOfferEligibility,
  isOfferChoiceEnabled,
} from "./offer-choice";

/**
 * Chef 10, 10-B1 — « E · Le choix de l'offre » : activation (désactivée par
 * défaut), tarif configurable (jamais dans le code), éligibilité gratuite
 * lue du statut officiel, et aucune acquisition de droit.
 */

const NOW = Date.parse("2026-11-30T12:00:00Z");
const open: OwnerFreePublicationStatus = { status: "window_open", windowUntil: "2026-12-05T12:00:00Z", activeFreeDrafts: 1, maxFreeDrafts: 3 };
const input = (overrides: Partial<Parameters<typeof describeOfferChoice>[0]> = {}) => ({
  enabled: true,
  accessLevel: "avis",
  firstPublicationOffered: true,
  freeStatus: open,
  price: null,
  now: NOW,
  ...overrides,
});

describe("10-B1 — activation", () => {
  it("is DISABLED by default: absent, empty or any value other than `enabled`", () => {
    expect(isOfferChoiceEnabled({})).toBe(false);
    for (const value of ["", "true", "1", "ENABLED", "enabled "]) expect(isOfferChoiceEnabled({ HERITAGE_OFFER_CHOICE: value })).toBe(false);
    expect(isOfferChoiceEnabled({ HERITAGE_OFFER_CHOICE: "enabled" })).toBe(true);
  });

  it("disabled: no interface E at all (the historical A → C path)", () => {
    expect(describeOfferChoice(input({ enabled: false }))).toBeUndefined();
  });
});

describe("10-B1 / 10-C.2 — tarif : aucune source dans le code", () => {
  it("the retired provisional variable is no longer read anywhere for display (10-C.2: the registry is the only source)", () => {
    for (const file of ["lib/memorial/offer/offer-choice.ts", "lib/commerce/family/runtime.ts", "app/pilote/preview/preview-pilot-action.ts"]) {
      const code = readFileSync(path.join(process.cwd(), file), "utf8");
      expect(code, file).not.toMatch(/process\.env\[?["'.]?HERITAGE_COMPLETE_OFFER_PRICE_CENTS|readCompleteOfferPrice\(/);
    }
  });

  it("the price is written in no application source of the interface", () => {
    for (const file of [
      "lib/memorial/offer/offer-choice.ts",
      "components/builder/preview/publication/OfferChoice.tsx",
      "components/builder/preview/PreviewPublicationPanel.tsx",
      "app/builder/[memorialId]/preview-actions.ts",
    ]) {
      const code = readFileSync(path.join(process.cwd(), file), "utf8");
      expect(code, file).not.toMatch(/9900|99\s*€|€\s*99/);
    }
  });
});

describe("UX-G — publication gratuite indisponible, dite avant la confirmation", () => {
  const used: OwnerFreePublicationStatus = { status: "used", nextOpensAt: null } as unknown as OwnerFreePublicationStatus;
  it("suit le statut officiel, que la porte du choix d'offre soit ouverte ou non", () => {
    expect(describeFreeUnavailable(input())).toBeUndefined();
    expect(describeFreeUnavailable(input({ freeStatus: used }))).toBe("used");
    expect(describeFreeUnavailable(input({ freeStatus: { ...open, windowUntil: "2026-11-30T11:59:59Z" } }))).toBe("expired");
    // Même règle que l'interface E : aucune éligibilité nouvelle.
    expect(describeOfferChoice(input({ freeStatus: used }))!.free.eligibility).toBe("used");
  });

  it("ne dit rien pour un hommage Premium, hors première publication, ou sans lecture sûre du statut", () => {
    expect(describeFreeUnavailable(input({ freeStatus: used, accessLevel: "complet" }))).toBeUndefined();
    expect(describeFreeUnavailable(input({ freeStatus: used, firstPublicationOffered: false }))).toBeUndefined();
    expect(describeFreeUnavailable(input({ freeStatus: { status: "unknown" } as OwnerFreePublicationStatus }))).toBeUndefined();
  });
});

describe("10-B1 — éligibilité gratuite (statut officiel du compte)", () => {
  it("open window → eligible; window past its end → expired", () => {
    expect(freeOfferEligibility(open, NOW)).toBe("eligible");
    expect(freeOfferEligibility({ ...open, windowUntil: "2026-11-30T11:59:59Z" }, NOW)).toBe("expired");
    expect(freeOfferEligibility({ ...open, windowUntil: "not a date" }, NOW)).toBe("expired");
  });

  it("used → used; expired → expired; a window that opens on the next save → eligible", () => {
    expect(freeOfferEligibility({ status: "used", renewsAt: null, activeFreeDrafts: 1, maxFreeDrafts: 3 }, NOW)).toBe("used");
    expect(freeOfferEligibility({ status: "expired", renewsAt: null, activeFreeDrafts: 1, maxFreeDrafts: 3 }, NOW)).toBe("expired");
    expect(freeOfferEligibility({ status: "opens_on_next_save", activeFreeDrafts: 1, maxFreeDrafts: 3 }, NOW)).toBe("eligible");
  });

  it("an unknown status never shows the interface (the Preview already fails closed)", () => {
    expect(describeOfferChoice(input({ freeStatus: { status: "unknown" } }))).toBeUndefined();
  });
});

describe("10-B1 — qui voit l'interface E", () => {
  it("only the FIRST publication of a FREE tribute", () => {
    expect(describeOfferChoice(input())).toBeDefined();
    expect(describeOfferChoice(input({ accessLevel: "complet" }))).toBeUndefined();
    expect(describeOfferChoice(input({ accessLevel: "premium" }))).toBeUndefined();
    expect(describeOfferChoice(input({ firstPublicationOffered: false }))).toBeUndefined();
  });

  it("describes both offers from the existing rules, and grants nothing", () => {
    const offer = describeOfferChoice(input({ price: { version: "pv:fictive", amountMinor: 9900, currency: "EUR", taxIncluded: true, payment: "one_time" } }));
    expect(offer).toEqual({
      free: { eligibility: "eligible", galleryLimit: 6 },
      complete: {
        price: { version: "pv:fictive", amountMinor: 9900, currency: "EUR", taxIncluded: true, payment: "one_time" },
        galleryTarget: COMPLETE_OFFER_GALLERY_TARGET,
        maxVideos: 6,
        maxVideoMinutes: 20,
        acquisition: "unavailable",
      },
    });
    // 10-C.1-C : contrat commercial acquis (500 photographies hors Hero), la
    // règle appliquée depuis 10-B3-A (GALLERY_COMPOSITION_CAP, HD414). 10-B1 annonçait 50.
    expect(COMPLETE_OFFER_GALLERY_TARGET).toBe(500);
  });
});
