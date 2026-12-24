import { describe, expect, it } from "vitest";
import { supportPublicationState } from "./support-publication";

const NOW = new Date("2026-06-01T00:00:00Z");
const PAST = "2026-05-01T00:00:00Z";
const FUTURE = "2026-07-01T00:00:00Z";
const free = { status: "published", accessLevel: "avis", freePublicUntil: FUTURE };
const premium = { status: "published", accessLevel: "complet", freePublicUntil: null, completeUntil: FUTURE };

describe("supportPublicationState", () => {
  it.each([
    ["draft", { ...free, status: "draft" }],
    ["ready", { ...free, status: "ready" }],
    ["editing", { ...premium, status: "editing" }],
    ["archived", { ...premium, status: "archived" }],
    ["online", free],
    ["online", premium],
    // A Premium tribute that predates the ten-year term has no deadline.
    ["online", { ...premium, completeUntil: null }],
    ["expired", { ...free, freePublicUntil: PAST }],
    ["expired", { ...premium, completeUntil: PAST }],
    ["withdrawn", { ...premium, voluntarilyWithdrawnAt: PAST }],
    ["keptPrivate", { ...premium, conversionKeptPrivateAt: PAST }],
    ["deleted", { ...premium, status: "archived", permanentlyDeletedAt: PAST }],
    ["unknown", { ...premium, status: "something-new" }],
  ])("reads %s", (expected, columns) => {
    expect(supportPublicationState(columns, NOW)).toBe(expected);
  });
});
