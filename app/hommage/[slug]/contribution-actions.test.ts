import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

const { createVisitorContributionDeps, createFamilyContributionDeps } = vi.hoisted(() => ({
  createVisitorContributionDeps: vi.fn(),
  createFamilyContributionDeps: vi.fn(),
}));
vi.mock("@/lib/memorial/contributions/server-contributions", () => ({ createVisitorContributionDeps, createFamilyContributionDeps }));
// Le verrou de publication est fermé en production ; les tests du moteur l'ouvrent explicitement.
const readiness = vi.hoisted(() => ({ CONTRIBUTIONS_DEPOSIT_PUBLIC_READY: true }));
vi.mock("@/config/contributions-deposit-readiness", () => readiness);

const visitor = await import("./contribution-actions");
const family = await import("@/lib/memorial/contributions/family-contribution-actions");

/**
 * M8-E2 — les points d'entrée Server Action : configuration serveur
 * absente (aucun secret, aucune clé) = indisponible, jamais une exception
 * ni un dépôt ouvert ; arguments forgés passés tels quels au moteur, qui
 * les refuse.
 */
beforeEach(() => {
  createVisitorContributionDeps.mockReset();
  createFamilyContributionDeps.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("M8-E6-P — verrou serveur du dépôt", () => {
  it("verrou fermé : les quatre actions de dépôt répondent unavailable sans rien construire ni écrire, secret et base en place", async () => {
    readiness.CONTRIBUTIONS_DEPOSIT_PUBLIC_READY = false;
    try {
      const submit = vi.fn();
      createVisitorContributionDeps.mockReturnValue({ secrets: { current: "s".repeat(40), previous: null }, now: () => new Date(), repository: { submit } });
      expect(await visitor.openContributionWindow("a1b2c3d4e5f6")).toEqual({ status: "unavailable" });
      expect(await visitor.depositContributionText({ slug: "a1b2c3d4e5f6", type: "condolence", authorName: "A", text: "B", formToken: "x" })).toEqual({ status: "unavailable" });
      expect(await visitor.beginContributionPhoto({ slug: "a1b2c3d4e5f6", declaredMimeType: "image/jpeg", formToken: "x" })).toEqual({ status: "unavailable" });
      expect(await visitor.completeContributionPhoto({ slug: "a1b2c3d4e5f6", mediaId: "m", photoTicket: "t", authorName: "A", formToken: "x" })).toEqual({ status: "unavailable" });
      expect(createVisitorContributionDeps).not.toHaveBeenCalled();
      expect(submit).not.toHaveBeenCalled();
    } finally {
      readiness.CONTRIBUTIONS_DEPOSIT_PUBLIC_READY = true;
    }
  });

  it("verrou fermé : Album et liens photo indisponibles avant construction des dépendances", async () => {
    readiness.CONTRIBUTIONS_DEPOSIT_PUBLIC_READY = false;
    try {
      expect(await visitor.loadContributions("a1b2c3d4e5f6", null)).toEqual({ status: "unavailable" });
      expect(await visitor.renewContributionPhotos("a1b2c3d4e5f6", ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"])).toEqual({ status: "unavailable" });
      expect(createVisitorContributionDeps).not.toHaveBeenCalled();
    } finally {
      readiness.CONTRIBUTIONS_DEPOSIT_PUBLIC_READY = true;
    }
  });
});

describe("M8-E2 — Server Actions publiques", () => {
  it("configuration manquante : chaque action répond unavailable", async () => {
    createVisitorContributionDeps.mockImplementation(() => {
      throw new Error("Missing environment variable SUPABASE_SERVICE_ROLE_KEY");
    });
    expect(await visitor.openContributionWindow("a1b2c3d4e5f6")).toEqual({ status: "unavailable" });
    expect(await visitor.depositContributionText({ slug: "a1b2c3d4e5f6", type: "condolence", authorName: "A", text: "B", formToken: "x" })).toEqual({ status: "unavailable" });
    expect(await visitor.beginContributionPhoto({ slug: "a1b2c3d4e5f6", declaredMimeType: "image/jpeg", formToken: "x" })).toEqual({ status: "unavailable" });
    expect(await visitor.completeContributionPhoto({ slug: "a1b2c3d4e5f6", mediaId: "m", photoTicket: "t", authorName: "A", formToken: "x" })).toEqual({ status: "unavailable" });
    expect(await visitor.loadContributions("a1b2c3d4e5f6", null)).toEqual({ status: "unavailable" });
  });

  it("sans secret de formulaire (aucun secret de production créé à cette étape) : le dépôt est fermé", async () => {
    const submit = vi.fn();
    createVisitorContributionDeps.mockReturnValue({ secrets: null, now: () => new Date(), repository: { submit } });
    expect(await visitor.openContributionWindow("a1b2c3d4e5f6")).toEqual({ status: "unavailable" });
    expect(await visitor.depositContributionText({ slug: "a1b2c3d4e5f6", type: "condolence", authorName: "A", text: "B", formToken: "x" })).toEqual({ status: "unavailable" });
    expect(submit).not.toHaveBeenCalled();
  });

  it("un appel forgé (null, champ piège) est refusé sans écriture", async () => {
    const submit = vi.fn();
    createVisitorContributionDeps.mockReturnValue({ secrets: { current: "s".repeat(40), previous: null }, now: () => new Date(), repository: { submit } });
    expect(await visitor.depositContributionText(null as never)).toEqual({ status: "refused" });
    expect(await visitor.depositContributionText({ slug: "a1b2c3d4e5f6", type: "condolence", authorName: "A", text: "B", formToken: "x", website: "spam" })).toEqual({ status: "refused" });
    expect(submit).not.toHaveBeenCalled();
  });
});

describe("M8-E2 — Server Actions familiales", () => {
  it("configuration manquante : unavailable", async () => {
    createFamilyContributionDeps.mockImplementation(() => {
      throw new Error("missing");
    });
    expect(await family.getPendingContributionCounts()).toEqual({ status: "unavailable" });
    expect(await family.moderateFamilyContribution("x", "approve")).toEqual({ status: "unavailable" });
  });

  it("sans session propriétaire : denied, aucune RPC", async () => {
    const moderate = vi.fn();
    createFamilyContributionDeps.mockReturnValue({ resolveOwnerId: async () => null, authorizeMemorial: async () => null, repository: { moderate } });
    expect(await family.moderateFamilyContribution("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "approve")).toEqual({ status: "denied" });
    expect(await family.updateContributionCategories("11111111-1111-4111-8111-111111111111", { condolences: true, stories: true, photos: true })).toEqual({ status: "denied" });
    expect(moderate).not.toHaveBeenCalled();
  });
});
