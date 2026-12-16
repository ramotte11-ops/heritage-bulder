import { describe, expect, it } from "vitest";
import { LANGUAGES } from "@/config/languages";
import { enKeyConversion } from "@/lib/i18n/dictionaries/en";
import { esKeyConversion } from "@/lib/i18n/dictionaries/es";
import { frKeyConversion } from "@/lib/i18n/dictionaries/fr";
import { keyConversionTexts, TERMINAL_NOTICES, type KeyConversionNotice, type KeyConversionStage } from "./key-conversion-view";

/** Chef 14, 14-T2 — le parcours « clé » existe en FR, EN et ES, sans trou ni phrase en dur. */

const STAGES: readonly KeyConversionStage[] = ["draft", "online", "private_after_expiry", "withdrawn", "offline_editing"];
const NOTICES: readonly KeyConversionNotice[] = [
  "missing_key", "invalid_key", "key_refused", "key_expired", "key_pending", "authority_required", "already_premium",
  "not_recoverable", "memorial_closed", "deletion_pending", "email_unverified", "payment_in_progress",
  "conversion_pending", "confirmation_required", "rate_limited", "refused", "unavailable",
];

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

describe("key conversion texts", () => {
  it("every language has every text, non-empty, with the same placeholders as English", () => {
    for (const dictionary of [frKeyConversion, esKeyConversion]) {
      expect(Object.keys(dictionary).sort()).toEqual(Object.keys(enKeyConversion).sort());
      for (const [key, english] of Object.entries(enKeyConversion)) {
        const text = dictionary[key as keyof typeof enKeyConversion];
        expect(text.trim(), key).not.toBe("");
        expect(placeholders(text), key).toEqual(placeholders(english));
      }
    }
  });

  it("every stage and notice resolves in every language, and the three languages differ", () => {
    for (const stage of STAGES) {
      const before = LANGUAGES.map((language) => keyConversionTexts(language).stageBefore(stage));
      const after = LANGUAGES.map((language) => keyConversionTexts(language).stageAfter(stage));
      expect(new Set(before).size).toBe(3);
      expect(new Set(after).size).toBe(3);
    }
    for (const notice of NOTICES) {
      expect(new Set(LANGUAGES.map((language) => keyConversionTexts(language).notice(notice))).size).toBe(3);
    }
  });

  it("fills placeholders and formats dates in the screen's language", () => {
    expect(keyConversionTexts("fr").text("keyConversion.confirmCheckbox", { name: "Jeanne" })).toContain("Jeanne");
    expect(keyConversionTexts("en").text("keyConversion.photoAlt", { name: "Jeanne" })).toBe("Photograph of Jeanne");
    const iso = "2036-12-16T10:00:00.000Z";
    expect(keyConversionTexts("fr").date(iso)).toBe("16 décembre 2036");
    expect(keyConversionTexts("en").date(iso)).toBe("16 December 2036");
    expect(keyConversionTexts("es").date(iso)).toBe("16 de diciembre de 2036");
    expect(keyConversionTexts("es").date(null)).toBeNull();
    expect(keyConversionTexts("es").date("not a date")).toBeNull();
  });

  it("F1: privacy after expiry is never worded as a withdrawal requested by the family", () => {
    expect(keyConversionTexts("fr").stageBefore("private_after_expiry")).toContain("Il ne s’agit pas d’un retrait de votre part");
    expect(keyConversionTexts("en").stageBefore("private_after_expiry")).toContain("not a withdrawal on your part");
    expect(keyConversionTexts("es").stageBefore("private_after_expiry")).toContain("No se trata de una retirada");
  });

  it("a pending conversion stops the flow; an authority-managed key lets the family try another key", () => {
    expect(TERMINAL_NOTICES.has("conversion_pending")).toBe(true);
    expect(TERMINAL_NOTICES.has("authority_required")).toBe(false);
  });
});
