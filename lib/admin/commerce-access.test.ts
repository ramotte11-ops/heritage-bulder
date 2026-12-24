import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(), getClaims: vi.fn(), getUser: vi.fn(),
  commerceAdminReadsRuntime: vi.fn(), heritageTrafficAllowed: vi.fn(), summary: vi.fn(),
  createServerSupabaseClient: vi.fn(),
}));
vi.mock("@/lib/supabase/server-client", () => ({ createServerSupabaseClient: mocks.createServerSupabaseClient }));
vi.mock("@/lib/commerce/admin/runtime", () => ({ commerceAdminReadsRuntime: mocks.commerceAdminReadsRuntime }));
vi.mock("@/lib/owner/deletion-recovery-gate", () => ({ heritageTrafficAllowed: mocks.heritageTrafficAllowed }));

import { authorizeCommerceAdmin, readCommerce } from "./commerce-access";

const userId = "a0000000-0000-4000-8000-000000000001";
const sessionId = "a0000000-0000-4000-8000-000000000002";
const issuer = "http://127.0.0.1:4302/auth/v1";
const metadata = { heritage_role: "admin", heritage_capabilities: ["commerce.read", "other"] };

function claims(overrides: Record<string, unknown> = {}) {
  return { data: { claims: {
    iss: issuer, sub: userId, session_id: sessionId, aal: "aal2",
    aud: "authenticated", role: "authenticated", exp: Math.floor(Date.now() / 1000) + 60,
    ...overrides,
  } }, error: null };
}

function identity(overrides: Record<string, unknown> = {}) {
  return { data: { user: { id: userId, app_metadata: metadata, factors: [{ status: "verified" }], ...overrides } }, error: null };
}

function read() {
  return readCommerce((runtime, context) =>
    runtime.summary(context, { from: "2026-11-01T00:00:00Z", to: "2026-12-01T00:00:00Z" }));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("CONTEXT", undefined);
  vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", "test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:4302");
  mocks.createServerSupabaseClient.mockResolvedValue({ auth: mocks });
  mocks.getSession.mockResolvedValue({ data: { session: { access_token: "same-candidate-token", user: { app_metadata: metadata } } } });
  mocks.getClaims.mockResolvedValue(claims());
  mocks.getUser.mockResolvedValue(identity());
  mocks.heritageTrafficAllowed.mockReturnValue(true);
  mocks.commerceAdminReadsRuntime.mockReturnValue({ summary: mocks.summary });
  mocks.summary.mockResolvedValue({ status: "ok", data: {} });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("accès commercial serveur", () => {
  it.each([
    ["HERITAGE_COMMERCE_ENVIRONMENT", "live"],
    ["HERITAGE_COMMERCE_ENVIRONMENT", ""],
    ["NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co"],
    ["NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:4302@remote.example"],
    ["NODE_ENV", "production"],
    ["CONTEXT", "production"],
  ])("cloisonne la base de recette (%s=%s)", async (key, value) => {
    vi.stubEnv(key, value);
    await expect(read()).resolves.toEqual({ status: "denied" });
    expect(mocks.createServerSupabaseClient).not.toHaveBeenCalled();
    expect(mocks.commerceAdminReadsRuntime).not.toHaveBeenCalled();
  });

  describe("production publiée", () => {
    const host = "https://abcdefghijklmnopqrst.supabase.co";
    const deploy = { site: { id: "site-1" }, deploy: { context: "production", published: true } };
    beforeEach(() => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", host);
      vi.stubEnv("HERITAGE_DELETION_BLOBS_SITE", "site-1");
      vi.stubGlobal("Netlify", { context: deploy });
      mocks.getClaims.mockResolvedValue(claims({ iss: host + "/auth/v1" }));
    });
    afterEach(() => { vi.unstubAllGlobals(); });

    it.each(["test", "live"])("accepte le même compte vérifié (%s)", async (environment) => {
      vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", environment);
      await expect(read()).resolves.toEqual({ status: "ok", data: {} });
    });

    it.each([
      ["simple mot de passe", { aal: "aal1" }],
      ["autre projet Supabase", { iss: "https://zzzzzzzzzzzzzzzzzzzz.supabase.co/auth/v1" }],
      ["émetteur local", { iss: "http://127.0.0.1:4302/auth/v1" }],
    ])("garde chaque contrôle d’identité (%s)", async (_case, overrides) => {
      mocks.getClaims.mockResolvedValue(claims({ iss: host + "/auth/v1", ...overrides }));
      await expect(read()).resolves.toEqual({ status: "denied" });
      expect(mocks.commerceAdminReadsRuntime).not.toHaveBeenCalled();
    });

    it.each([
      ["aperçu", { ...deploy, deploy: { context: "deploy-preview", published: true } }],
      ["ancien déploiement", { ...deploy, deploy: { context: "production", published: false } }],
      ["autre site", { ...deploy, site: { id: "site-2" } }],
      ["hors Netlify", undefined],
    ])("reste fermé ailleurs (%s)", async (_case, context) => {
      vi.stubGlobal("Netlify", { context });
      await expect(read()).resolves.toEqual({ status: "denied" });
      expect(mocks.createServerSupabaseClient).not.toHaveBeenCalled();
    });

    it.each([
      ["HERITAGE_COMMERCE_ENVIRONMENT", ""],
      ["HERITAGE_DELETION_BLOBS_SITE", ""],
      ["NEXT_PUBLIC_SUPABASE_URL", "http://abcdefghijklmnopqrst.supabase.co"],
      ["NEXT_PUBLIC_SUPABASE_URL", "https://abcdefghijklmnopqrst.supabase.co.example.com"],
      ["NEXT_PUBLIC_SUPABASE_URL", "https://x@abcdefghijklmnopqrst.supabase.co"],
    ])("reste fermé si la configuration est absente ou douteuse (%s=%s)", async (key, value) => {
      vi.stubEnv(key, value);
      await expect(read()).resolves.toEqual({ status: "denied" });
      expect(mocks.createServerSupabaseClient).not.toHaveBeenCalled();
    });

    it("respecte le verrou de restauration", async () => {
      mocks.heritageTrafficAllowed.mockReturnValue(false);
      await expect(read()).resolves.toEqual({ status: "recovery_locked" });
    });
  });

  it("applique le verrou de restauration avant Auth et toute lecture", async () => {
    mocks.heritageTrafficAllowed.mockReturnValue(false);
    await expect(read()).resolves.toEqual({ status: "recovery_locked" });
    expect(mocks.createServerSupabaseClient).not.toHaveBeenCalled();
    expect(mocks.commerceAdminReadsRuntime).not.toHaveBeenCalled();
  });

  it("refuse un visiteur anonyme", async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null } });
    await expect(read()).resolves.toEqual({ status: "denied" });
    expect(mocks.getClaims).not.toHaveBeenCalled();
    expect(mocks.commerceAdminReadsRuntime).not.toHaveBeenCalled();
  });

  it.each([
    ["JWT expiré", { exp: 1 }],
    ["MFA absente", { aal: "aal1" }],
    ["émetteur différent", { iss: "https://other.invalid/auth/v1" }],
    ["session absente", { session_id: undefined }],
    ["session nulle", { session_id: "00000000-0000-0000-0000-000000000000" }],
    ["session OAuth tierce", { client_id: "external" }],
  ])("refuse les preuves non conformes (%s)", async (_case, overrides) => {
    mocks.getClaims.mockResolvedValue(claims(overrides));
    await expect(read()).resolves.toEqual({ status: "denied" });
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.commerceAdminReadsRuntime).not.toHaveBeenCalled();
  });

  it.each([
    ["propriétaire familial", { app_metadata: {}, user_metadata: metadata }],
    ["administrateur sans capacité", { app_metadata: { heritage_role: "admin" }, user_metadata: metadata }],
    ["capacité de forme incorrecte", { app_metadata: { heritage_role: "admin", heritage_capabilities: "commerce.read" } }],
    ["facteur supprimé", { factors: [{ status: "unverified" }] }],
    ["identité discordante", { id: sessionId }],
  ])("refuse une identité ou un droit non autoritatif (%s)", async (_case, overrides) => {
    mocks.getUser.mockResolvedValue(identity(overrides));
    await expect(read()).resolves.toEqual({ status: "denied" });
    expect(mocks.commerceAdminReadsRuntime).not.toHaveBeenCalled();
  });

  it.each([
    ["désactivé jusqu’à une date future", "2999-01-01T00:00:00Z"],
    ["désactivation illisible", "pas-une-date"],
  ])("10-C.2-R1 — refuse un compte administrateur désactivé (%s)", async (_case, bannedUntil) => {
    mocks.getUser.mockResolvedValue(identity({ banned_until: bannedUntil }));
    await expect(read()).resolves.toEqual({ status: "denied" });
    expect(mocks.commerceAdminReadsRuntime).not.toHaveBeenCalled();
  });

  it.each([
    ["désactivation expirée", "2000-01-01T00:00:00Z"],
    ["champ vide", ""],
    ["champ nul", null],
  ])("10-C.2-R1 — n’interprète pas comme désactivé un compte dont la désactivation est levée (%s)", async (_case, bannedUntil) => {
    mocks.getUser.mockResolvedValue(identity({ banned_until: bannedUntil }));
    await expect(read()).resolves.toEqual({ status: "ok", data: {} });
  });

  it("refuse un jeton rejeté par Supabase et ignore la session déclarée dans le cookie", async () => {
    mocks.getClaims.mockResolvedValue({ data: null, error: { code: "bad_jwt" } });
    await expect(read()).resolves.toEqual({ status: "denied" });
    expect(mocks.commerceAdminReadsRuntime).not.toHaveBeenCalled();
  });

  it("vérifie de nouveau le même jeton au moment de la lecture après une route autorisée", async () => {
    mocks.getUser.mockResolvedValueOnce(identity()).mockResolvedValueOnce({
      data: { user: null }, error: { code: "session_not_found" },
    });
    await expect(authorizeCommerceAdmin()).resolves.toMatchObject({ status: "granted" });
    await expect(read()).resolves.toEqual({ status: "denied" });
    expect(mocks.getClaims.mock.calls).toEqual([["same-candidate-token"], ["same-candidate-token"]]);
    expect(mocks.getUser.mock.calls).toEqual(mocks.getClaims.mock.calls);
    expect(mocks.commerceAdminReadsRuntime).not.toHaveBeenCalled();
  });

  it("transmet uniquement l’identité vérifiée et la capacité commerciale", async () => {
    await expect(read()).resolves.toEqual({ status: "ok", data: {} });
    expect(mocks.summary).toHaveBeenCalledOnce();
    expect(mocks.summary.mock.calls[0][0]).toEqual({ adminAuthUserId: userId, capabilities: ["commerce.read"] });
  });

  it("normalise et journalise une panne sans secret ni message fournisseur", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.summary.mockRejectedValue(new Error("incident privé / pi_confidentiel / jeton"));
    await expect(read()).resolves.toEqual({ status: "unavailable" });
    expect(warn.mock.calls).toEqual([["[admin:commerce] lecture_indisponible"]]);
  });
});
