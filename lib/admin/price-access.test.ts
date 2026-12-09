import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PriceManager } from "@/lib/commerce/pricing/price-manager";
import type { PriceVersion } from "@/lib/commerce/pricing/price-registry";

/**
 * Chef 10, 10-C.2 — contrats serveur de gestion du tarif : refus par défaut,
 * capacité dédiée, AAL2, réauthentification récente, barrière de
 * restauration, réautorisation avant chaque mutation, aucune fuite.
 */

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(), getClaims: vi.fn(), getUser: vi.fn(),
  heritageTrafficAllowed: vi.fn(), createServerSupabaseClient: vi.fn(), commercePricingRuntime: vi.fn(),
}));
vi.mock("@/lib/supabase/server-client", () => ({ createServerSupabaseClient: mocks.createServerSupabaseClient }));
vi.mock("@/lib/commerce/admin/runtime", () => ({ commerceAdminReadsRuntime: vi.fn() }));
vi.mock("@/lib/owner/deletion-recovery-gate", () => ({ heritageTrafficAllowed: mocks.heritageTrafficAllowed }));
vi.mock("@/lib/commerce/pricing/runtime", () => ({ commercePricingRuntime: mocks.commercePricingRuntime }));

import {
  COMMERCE_PRICE_MANAGE_CAPABILITY, PRICE_ERROR_MESSAGES, PRICE_REAUTH_MAX_AGE_SECONDS, confirmPriceActivation, listPriceVersions,
  prepareAdoptCurrent, preparePriceChange, prepareReturnToVersion, priceErrorMessage, readActivePrice, readPriceChange, recentSecondFactor,
  inspectPricePointer, resumePriceActivation, verifyPriceChange,
} from "./price-access";

const userId = "a0000000-0000-4000-8000-000000000001";
const sessionId = "a0000000-0000-4000-8000-000000000002";
const VERSION_ID = "b0000000-0000-4000-8000-000000000003";
const REQUEST_ID = "c0000000-0000-4000-8000-000000000004";
const issuer = "http://127.0.0.1:4302/auth/v1";
const now = () => Math.floor(Date.now() / 1000);
let capabilities: string[] = ["commerce.read", COMMERCE_PRICE_MANAGE_CAPABILITY];

function claims(overrides: Record<string, unknown> = {}) {
  return { data: { claims: {
    iss: issuer, sub: userId, session_id: sessionId, aal: "aal2",
    aud: "authenticated", role: "authenticated", exp: now() + 60,
    amr: [{ method: "password", timestamp: now() - 3600 }, { method: "totp", timestamp: now() - 30 }],
    ...overrides,
  } }, error: null };
}

const version = (over: Partial<PriceVersion> = {}): PriceVersion => ({
  versionId: VERSION_ID, versionKey: `pv:${VERSION_ID}`, amountCents: 12_900, currency: "eur", taxBehavior: "inclusive",
  state: "verified", source: "create", reusesVersionId: null, stripeProductRef: "prod_Hidden", stripePriceRef: "price_Hidden",
  stripeLookupKey: "heritage_pv_hidden", previousActiveId: null, previousAmountCents: 11_900, createdAt: "2026-12-08T10:00:00Z",
  createdBy: userId, providerAttempts: 1, providerReplayDeadline: null, verifiedAt: "2026-12-08T10:00:01Z", failureCode: null,
  activationRequestedAt: null, activatedAt: null, activatedBy: null, retiredAt: null, supersededBy: null, closedAt: null, closedBy: null,
  confirmation: "a".repeat(64), ...over,
});

type Mocked = { [K in keyof PriceManager]: ReturnType<typeof vi.fn> };
function manager(): Mocked {
  return {
    current: vi.fn(async () => ({ versionId: VERSION_ID, versionKey: `pv:${VERSION_ID}`, amountCents: 11_900, currency: "eur", taxBehavior: "inclusive", stripePriceRef: "price_Hidden", stripeProductRef: "prod_Hidden", activatedAt: "2026-12-01T00:00:00Z" })),
    prepare: vi.fn(async () => ({ status: "ok", change: version(), outcome: "verified" })),
    synchronize: vi.fn(), activate: vi.fn(async () => ({ status: "ok", change: version({ state: "active" }), outcome: "activated" })),
    resumeActivation: vi.fn(), cancelActivation: vi.fn(), abandon: vi.fn(),
    status: vi.fn(async () => ({ change: version(), nextStep: "confirm_activation", history: [{ fromState: null, toState: "prepared", actorKind: "admin", actorId: userId, reason: "prepared", facts: { stripe_price_ref: "price_Hidden" }, at: "2026-12-08T10:00:00Z" }], historyTotal: 1 })),
    history: vi.fn(async () => ({ items: [version()], nextCursor: null })),
    inspect: vi.fn(),
  } as unknown as Mocked;
}

let engine: ReturnType<typeof manager>;

beforeEach(() => {
  vi.resetAllMocks();
  capabilities = ["commerce.read", COMMERCE_PRICE_MANAGE_CAPABILITY];
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("CONTEXT", undefined);
  vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", "test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:4302");
  mocks.createServerSupabaseClient.mockResolvedValue({ auth: mocks });
  mocks.getSession.mockResolvedValue({ data: { session: { access_token: "candidate", user: { app_metadata: { heritage_capabilities: ["*"] } } } } });
  mocks.getClaims.mockResolvedValue(claims());
  mocks.getUser.mockImplementation(async () => ({ data: { user: { id: userId, app_metadata: { heritage_role: "admin", heritage_capabilities: capabilities }, factors: [{ status: "verified" }] } }, error: null }));
  mocks.heritageTrafficAllowed.mockReturnValue(true);
  engine = manager();
  mocks.commercePricingRuntime.mockReturnValue(engine);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("10-C.2 — réauthentification récente (claim amr signé)", () => {
  it("accepts a second factor verified within the policy window only", () => {
    const t = 1_800_000_000;
    expect(recentSecondFactor([{ method: "totp", timestamp: t - 10 }], t)).toBe(true);
    expect(recentSecondFactor([{ method: "mfa/webauthn", timestamp: t - PRICE_REAUTH_MAX_AGE_SECONDS }], t)).toBe(true);
    expect(recentSecondFactor([{ method: "totp", timestamp: t - PRICE_REAUTH_MAX_AGE_SECONDS - 1 }], t)).toBe(false);
  });
  it("refuses a password-only login, a timestamp-less (RFC 8176) claim, a future timestamp, or garbage", () => {
    const t = 1_800_000_000;
    expect(recentSecondFactor([{ method: "password", timestamp: t }], t)).toBe(false);
    expect(recentSecondFactor(["totp", "password"], t)).toBe(false);
    expect(recentSecondFactor([{ method: "totp", timestamp: t + 3600 }], t)).toBe(false);
    for (const bad of [undefined, null, "totp", {}, [null], [{ method: "totp", timestamp: "now" }], [{ method: "totp", timestamp: 1.5 }]]) {
      expect(recentSecondFactor(bad, t)).toBe(false);
    }
  });
});

describe("10-C.2 — gestion du tarif : refus par défaut", () => {
  it("commerce.read is NOT enough: the dedicated capability is required, for reads and mutations", async () => {
    capabilities = ["commerce.read"];
    expect(await readActivePrice()).toEqual({ status: "denied", message: PRICE_ERROR_MESSAGES.denied });
    expect((await preparePriceChange({ requestId: REQUEST_ID, amountMinor: 12_900 })).status).toBe("denied");
    expect(mocks.commercePricingRuntime).not.toHaveBeenCalled();
  });

  it("the browser-side session user is never authority; only the verified identity's app_metadata counts", async () => {
    capabilities = [];
    expect((await readActivePrice()).status).toBe("denied");
  });

  it.each([
    ["aal1", { aal: "aal1" }],
    ["expired", { exp: now() - 1 }],
    ["foreign issuer", { iss: "https://evil.example/auth/v1" }],
    ["anonymous", { is_anonymous: true }],
  ])("refuses a session that is not strong (%s)", async (_label, over) => {
    mocks.getClaims.mockResolvedValue(claims(over));
    expect((await readActivePrice()).status).toBe("denied");
    expect((await preparePriceChange({ requestId: REQUEST_ID, amountMinor: 12_900 })).status).toBe("denied");
  });

  it("only a loopback test environment can run this lot (no live, no deployed context)", async () => {
    vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", "live");
    expect((await readActivePrice()).status).toBe("denied");
    vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", "test");
    vi.stubEnv("CONTEXT", "production");
    expect((await readActivePrice()).status).toBe("denied");
    expect(mocks.getSession).not.toHaveBeenCalled();
  });

  it("Chef 11 restore barrier: nothing is read or changed", async () => {
    mocks.heritageTrafficAllowed.mockReturnValue(false);
    expect((await readActivePrice()).status).toBe("recovery_locked");
    expect((await preparePriceChange({ requestId: REQUEST_ID, amountMinor: 12_900 })).status).toBe("recovery_locked");
    expect(mocks.getSession).not.toHaveBeenCalled();
  });

  it("price management switched off: not configured, said in business language", async () => {
    mocks.commercePricingRuntime.mockReturnValue(null);
    expect(await readActivePrice()).toEqual({ status: "not_configured", message: PRICE_ERROR_MESSAGES.not_configured });
  });

  it("mutations require a recent second factor; reads do not", async () => {
    mocks.getClaims.mockResolvedValue(claims({ amr: [{ method: "totp", timestamp: now() - PRICE_REAUTH_MAX_AGE_SECONDS - 60 }] }));
    expect((await readActivePrice()).status).toBe("ok");
    expect(await preparePriceChange({ requestId: REQUEST_ID, amountMinor: 12_900 })).toEqual({ status: "reauthentication_required", message: PRICE_ERROR_MESSAGES.reauthentication_required });
    expect(engine.prepare).not.toHaveBeenCalled();
  });
});

describe("10-C.2 — gestion du tarif : contrats", () => {
  it("reads the active price from the registry, without Stripe identifiers", async () => {
    const result = await readActivePrice();
    expect(result).toEqual({ status: "ok", data: { version: `pv:${VERSION_ID}`, versionId: VERSION_ID, amountMinor: 11_900, currency: "EUR", activatedAt: "2026-12-01T00:00:00Z" } });
    expect(JSON.stringify(result)).not.toMatch(/Hidden|price_|prod_/);
  });

  it("a change view carries the confirmation fingerprint and the history, never Stripe facts", async () => {
    const result = await readPriceChange(VERSION_ID);
    expect(result.status).toBe("ok");
    expect(JSON.stringify(result)).not.toMatch(/Hidden|heritage_pv_|stripe/i);
    expect(result.status === "ok" && result.data.change.confirmation).toBe("a".repeat(64));
    const list = await listPriceVersions(10);
    expect(JSON.stringify(list)).not.toMatch(/Hidden|heritage_pv_/);
  });

  it("prepare passes the verified identity as author (never the browser's) and re-authorizes before each step", async () => {
    engine.prepare.mockImplementation(async (actor: string, input: unknown, reauthorize: () => Promise<boolean>) => {
      expect(actor).toBe(userId);
      expect(input).toEqual({ requestId: REQUEST_ID, source: "create", amountCents: 12_900 });
      expect(await reauthorize()).toBe(true);
      return { status: "ok", change: version(), outcome: "verified" };
    });
    const before = mocks.getUser.mock.calls.length;
    expect((await preparePriceChange({ requestId: REQUEST_ID, amountMinor: 12_900 })).status).toBe("ok");
    expect(mocks.getUser.mock.calls.length - before).toBe(2);
  });

  it("revocation mid-operation stops the next step (capability removed, session gone, other user)", async () => {
    let reauth: (() => Promise<boolean>) | null = null;
    engine.activate.mockImplementation(async (_a: string, _v: string, _c: string, r: () => Promise<boolean>) => {
      reauth = r;
      return { status: "denied" };
    });
    await confirmPriceActivation({ versionId: VERSION_ID, confirmation: "a".repeat(64) });
    capabilities = ["commerce.read"];
    expect(await reauth!()).toBe(false);
    capabilities = ["commerce.read", COMMERCE_PRICE_MANAGE_CAPABILITY];
    mocks.getUser.mockResolvedValueOnce({ data: { user: null }, error: { message: "session not found" } });
    expect(await reauth!()).toBe(false);
    mocks.getClaims.mockResolvedValueOnce(claims({ sub: "a0000000-0000-4000-8000-000000000009" }));
    expect(await reauth!()).toBe(false);
    mocks.getClaims.mockResolvedValueOnce(claims({ amr: [{ method: "totp", timestamp: now() - 3600 }] }));
    expect(await reauth!()).toBe(false);
    expect(await reauth!()).toBe(true);
  });

  it("a return to an old amount is a new, re-verified decision (reuse), not a reactivation", async () => {
    await prepareReturnToVersion({ requestId: REQUEST_ID, versionId: VERSION_ID, amountMinor: 11_900 });
    expect(engine.prepare).toHaveBeenCalledWith(userId, { requestId: REQUEST_ID, source: "reuse", amountCents: 11_900, reuseVersionId: VERSION_ID }, expect.any(Function));
  });

  it("refusals and pending states come back as stable codes with business messages, never technical detail", async () => {
    engine.prepare.mockResolvedValue({ status: "refused", reason: "change_in_progress" });
    expect(await preparePriceChange({ requestId: REQUEST_ID, amountMinor: 12_900 })).toEqual({ status: "refused", reason: "change_in_progress", message: PRICE_ERROR_MESSAGES.change_in_progress });
    engine.activate.mockResolvedValue({ status: "pending", reason: "pointer_unknown", change: version({ state: "activating" }) });
    const pending = await confirmPriceActivation({ versionId: VERSION_ID, confirmation: "a".repeat(64) });
    expect(pending).toMatchObject({ status: "pending", reason: "pointer_unknown", message: PRICE_ERROR_MESSAGES.pointer_unknown });
    expect(JSON.stringify(pending)).not.toMatch(/Hidden/);
    engine.prepare.mockRejectedValue(new Error("db password=secret"));
    const failed = await preparePriceChange({ requestId: REQUEST_ID, amountMinor: 12_900 });
    expect(failed).toEqual({ status: "unavailable", message: PRICE_ERROR_MESSAGES.unavailable });
    expect(priceErrorMessage("state_retired")).toMatch(/étape/);
    expect(priceErrorMessage("anything_else")).toBe(PRICE_ERROR_MESSAGES.unavailable);
  });
});

// ---------------------------------------------------------------------------
// 10-C.2-R1 — de bout en bout : contrats réels, moteur réel, registre en
// mémoire, simulateur Stripe. L'authentification Supabase (simulée) change
// PENDANT l'opération, entre deux effets ou pendant un appel déjà envoyé.
// ---------------------------------------------------------------------------
describe("10-C.2-R1 — réautorisation aux frontières d'effets, de bout en bout", () => {
  const PRODUCT = "prod_SimR1Access";
  const POINTER = "sim_r1_access_pointer";

  async function realEngine() {
    const { createPriceManager } = await vi.importActual<typeof import("@/lib/commerce/pricing/price-manager")>("@/lib/commerce/pricing/price-manager");
    const { MemoryRegistry } = await import("@/lib/commerce/pricing/memory-price-registry.test-support");
    const { FakeStripe } = await import("@/lib/commerce/stripe/fake-provider");
    let clock = 0;
    const registry = new MemoryRegistry(() => new Date(Date.UTC(2026, 11, 9, 9, 0, clock++)).toISOString(), userId, PRODUCT);
    const fake = new FakeStripe({ nowSeconds: 1_796_000_000, idNamespace: "R1A" });
    fake.addPrice({ id: "price_SimR1AccessOld", productId: PRODUCT, unitAmount: 11_900 }, POINTER);
    registry.seedActive(11_900, "price_SimR1AccessOld");
    const real = createPriceManager({ registry, provider: fake, environment: "test", productId: PRODUCT, pointerLookupKey: POINTER });
    mocks.commercePricingRuntime.mockReturnValue(real);
    const states = () => [...registry.versions.values()].map((v) => `${v.amountCents}:${v.state}`).join(",");
    const v129 = () => [...registry.versions.values()].find((v) => v.amountCents === 12_900)!;
    return { registry, fake, states, v129 };
  }
  const stripeCalls = (fake: { calls: Record<string, number> }) => Object.entries(fake.calls).filter(([, n]) => n > 0).map(([m, n]) => `${m}:${n}`).sort();

  it("each effect gets its own online verification (no cached decision): entry + one per effect", async () => {
    const { states } = await realEngine();
    const before = mocks.getUser.mock.calls.length;
    const result = await preparePriceChange({ requestId: REQUEST_ID, amountMinor: 12_900 });
    expect(result).toMatchObject({ status: "ok", data: { outcome: "verified" } });
    // entrée + registry.prepare + beginProviderRequest + createPrice + recordObservation
    expect(mocks.getUser.mock.calls.length - before).toBe(5);
    expect(states()).toBe("11900:active,12900:verified");
  });

  it("capability removed while the Stripe creation is in flight: nothing more is written; pending, revoked; the price exists once and is recovered by an authorized admin with the same key", async () => {
    const { fake, states, v129 } = await realEngine();
    fake.during("createPrice", () => { capabilities = ["commerce.read"]; });
    const result = await preparePriceChange({ requestId: REQUEST_ID, amountMinor: 12_900 });
    expect(result).toMatchObject({ status: "pending", reason: "reauthorization_required", authorization: "denied", message: PRICE_ERROR_MESSAGES.reauthorization_revoked, data: { state: "provider_pending" } });
    expect(states()).toBe("11900:active,12900:provider_pending");
    expect(stripeCalls(fake)).toEqual(["createPrice:1"]);
    capabilities = ["commerce.read", COMMERCE_PRICE_MANAGE_CAPABILITY]; // un administrateur autorisé reprend
    expect(await verifyPriceChange(v129().versionId)).toMatchObject({ status: "ok", data: { change: { state: "verified" } } });
    expect(fake.designated(v129().stripeLookupKey)).toBe(v129().stripePriceRef); // le même prix, une seule création réelle
  });

  it("second factor expires while the pointer transfer is in flight: activation is never declared; purchase closed until resumed after re-authentication", async () => {
    const { fake, registry, states, v129 } = await realEngine();
    await preparePriceChange({ requestId: REQUEST_ID, amountMinor: 12_900 });
    const confirmation = registry.confirmationOf(v129().versionId);
    fake.during("designatePrice", () => { mocks.getClaims.mockResolvedValue(claims({ amr: [{ method: "totp", timestamp: now() - 3_600 }] })); });
    const result = await confirmPriceActivation({ versionId: v129().versionId, confirmation });
    expect(result).toMatchObject({ status: "pending", reason: "reauthorization_required", authorization: "reauthentication_required", message: PRICE_ERROR_MESSAGES.reauthorization_required, data: { state: "activating" } });
    expect(states()).toBe("11900:active,12900:activating");
    expect(fake.designated(POINTER)).toBe(v129().stripePriceRef); // pointeur déjà transféré : divergence visible, achat fermé (garde du parcours de paiement)
    mocks.getClaims.mockResolvedValue(claims()); // second facteur refait
    expect(await resumePriceActivation(v129().versionId)).toMatchObject({ status: "ok", data: { outcome: "activated" } });
    expect(states()).toBe("11900:retired,12900:active");
  });

  it("another session of the same admin, or another admin, mid-operation: stop (identity change refused)", async () => {
    for (const other of [{ session_id: "a0000000-0000-4000-8000-0000000000ff" }, { sub: "a0000000-0000-4000-8000-0000000000ee" }]) {
      const { fake, states } = await realEngine();
      mocks.getClaims.mockReset();
      mocks.getClaims.mockResolvedValueOnce(claims()).mockResolvedValueOnce(claims()).mockResolvedValue(claims(other));
      if ("sub" in other) mocks.getUser.mockImplementation(async () => ({ data: { user: { id: (await mocks.getClaims.mock.results.at(-1)!.value).data.claims.sub, app_metadata: { heritage_role: "admin", heritage_capabilities: capabilities }, factors: [{ status: "verified" }] } }, error: null }));
      const result = await preparePriceChange({ requestId: REQUEST_ID, amountMinor: 12_900 });
      expect(result, JSON.stringify(other)).toMatchObject({ status: "pending", reason: "reauthorization_required", authorization: "denied" });
      expect(states()).toBe("11900:active,12900:prepared"); // seule la préparation (autorisée) a eu lieu
      expect(stripeCalls(fake)).toEqual([]);
    }
  });

  it("account disabled, restore barrier raised, or authorization server down between two effects: stop with the precise reason", async () => {
    const cases: [string, () => void, string][] = [
      ["disabled", () => mocks.getUser.mockImplementation(async () => ({ data: { user: { id: userId, banned_until: "2999-01-01T00:00:00Z", app_metadata: { heritage_role: "admin", heritage_capabilities: capabilities }, factors: [{ status: "verified" }] } }, error: null })), "denied"],
      ["restore", () => mocks.heritageTrafficAllowed.mockReturnValue(false), "recovery_locked"],
      ["auth down", () => mocks.getUser.mockRejectedValue(new Error("auth unreachable")), "unavailable"],
    ];
    for (const [label, flip, authorization] of cases) {
      const { fake, states } = await realEngine();
      fake.during("createPrice", flip);
      const result = await preparePriceChange({ requestId: REQUEST_ID, amountMinor: 12_900 });
      expect(result, label).toMatchObject({ status: "pending", reason: "reauthorization_required", authorization });
      expect(states(), label).toBe("11900:active,12900:provider_pending");
      expect(stripeCalls(fake), label).toEqual(["createPrice:1"]);
      vi.resetAllMocks();
      mocks.createServerSupabaseClient.mockResolvedValue({ auth: mocks });
      mocks.getSession.mockResolvedValue({ data: { session: { access_token: "candidate" } } });
      mocks.getClaims.mockResolvedValue(claims());
      mocks.getUser.mockImplementation(async () => ({ data: { user: { id: userId, app_metadata: { heritage_role: "admin", heritage_capabilities: capabilities }, factors: [{ status: "verified" }] } }, error: null }));
      mocks.heritageTrafficAllowed.mockReturnValue(true);
    }
  });

  it("bootstrap: refused before any Stripe read when the second factor is stale; a denial before any effect is a plain refusal", async () => {
    const { fake } = await realEngine();
    mocks.getClaims.mockResolvedValue(claims({ amr: [{ method: "totp", timestamp: now() - 3_600 }] }));
    expect(await prepareAdoptCurrent({ requestId: REQUEST_ID })).toEqual({ status: "reauthentication_required", message: PRICE_ERROR_MESSAGES.reauthentication_required });
    expect(fake.totalCalls()).toBe(0);
    // Autorisé à l'entrée, révoqué avant la lecture du pointeur : rien n'est lu, rien n'est écrit.
    mocks.getClaims.mockReset();
    mocks.getClaims.mockResolvedValueOnce(claims()).mockResolvedValue(claims({ amr: [{ method: "totp", timestamp: now() - 3_600 }] }));
    expect(await prepareAdoptCurrent({ requestId: REQUEST_ID })).toEqual({ status: "reauthentication_required", message: PRICE_ERROR_MESSAGES.reauthentication_required });
    expect(fake.totalCalls()).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 10-C.2-R2 — de bout en bout au niveau du TRANSPORT : contrats réels, moteur
// réel, VRAI adaptateur Stripe et SDK épinglé (client `required` comme le
// runtime de gestion du tarif), transport `fetch` simulé, aucun socket.
// L'autorisation change PENDANT la première lecture de la recherche par clé.
// ---------------------------------------------------------------------------
describe("10-C.2-R2 — réautorisation avant chaque requête HTTP, de bout en bout", () => {
  const PRODUCT = "prod_SimR2Access";
  const POINTER = "sim_r2_access_pointer";

  async function transportEngine() {
    const { createPriceManager } = await vi.importActual<typeof import("@/lib/commerce/pricing/price-manager")>("@/lib/commerce/pricing/price-manager");
    const { MemoryRegistry } = await import("@/lib/commerce/pricing/memory-price-registry.test-support");
    const { SimulatedStripeHttp } = await import("@/lib/commerce/stripe/simulated-stripe-http.test-support");
    const { createStripeProvider } = await import("@/lib/commerce/stripe/stripe-provider");
    let clock = 0;
    const registry = new MemoryRegistry(() => new Date(Date.UTC(2026, 11, 9, 9, 0, clock++)).toISOString(), userId, PRODUCT);
    const sim = new SimulatedStripeHttp(() => true);
    sim.addPrice({ id: "price_SimR2AccessOld", product: PRODUCT, lookup_key: POINTER });
    registry.seedActive(11_900, "price_SimR2AccessOld");
    const provider = createStripeProvider({ apiKey: "rk_test_SimulatedR2Only0000", httpClient: sim.httpClient(), transportAuthorization: "required" });
    const real = createPriceManager({ registry, provider, environment: "test", productId: PRODUCT, pointerLookupKey: POINTER });
    mocks.commercePricingRuntime.mockReturnValue(real);
    const v129 = () => [...registry.versions.values()].find((v) => v.amountCents === 12_900)!;
    // Création incertaine (500 sans renvoi) puis fenêtre de rejeu close : la reprise passe par la recherche en DEUX lectures.
    sim.inject((e) => e.method === "POST" && e.path === "/v1/prices", { kind: "server_error" });
    await preparePriceChange({ requestId: REQUEST_ID, amountMinor: 12_900 });
    if (v129().state !== "provider_unknown") throw new Error(`arrange: ${v129().state}`);
    registry.replayClosed = true;
    const lookups = () => sim.emissions.filter((e) => e.method === "GET" && e.path === "/v1/prices" && e.lookupKey === v129().stripeLookupKey).map((e) => `active=${e.active}`);
    return { registry, sim, v129, lookups };
  }

  const cases: [string, () => void, string][] = [
    ["second factor expires", () => mocks.getClaims.mockResolvedValue(claims({ amr: [{ method: "totp", timestamp: now() - 3_600 }] })), "reauthentication_required"],
    ["capability removed", () => { capabilities = ["commerce.read"]; }, "denied"],
    ["session changed", () => mocks.getClaims.mockResolvedValue(claims({ session_id: "a0000000-0000-4000-8000-0000000000ff" })), "denied"],
    ["account disabled", () => mocks.getUser.mockImplementation(async () => ({ data: { user: { id: userId, banned_until: "2999-01-01T00:00:00Z", app_metadata: { heritage_role: "admin", heritage_capabilities: capabilities }, factors: [{ status: "verified" }] } }, error: null })), "denied"],
    ["authorization server down", () => mocks.getUser.mockRejectedValue(new Error("auth unreachable")), "unavailable"],
    ["restore barrier raised", () => mocks.heritageTrafficAllowed.mockReturnValue(false), "recovery_locked"],
  ];

  for (const [label, flip, authorization] of cases) {
    it(`${label} during the first lookup read: second read never emitted, nothing written, no absence concluded, version recoverable, active price kept; then resumed after re-authentication without a new price`, async () => {
      const { registry, sim, v129, lookups } = await transportEngine();
      const postsBefore = sim.count("POST", "/v1/prices");
      sim.during = (e) => {
        if (e.method === "GET" && e.active === "true") flip();
      };
      const result = await verifyPriceChange(v129().versionId);
      sim.during = null;
      expect(result, label).toMatchObject({ status: "pending", reason: "reauthorization_required", authorization, data: { state: "provider_unknown" } });
      expect(lookups(), label).toEqual(["active=true"]);
      expect(v129().failureCode, label).not.toBe("lookup_empty");
      expect((await registry.readActive())?.amountCents, label).toBe(11_900);
      // Réauthentification : état d'autorisation de départ.
      capabilities = ["commerce.read", COMMERCE_PRICE_MANAGE_CAPABILITY];
      mocks.getClaims.mockResolvedValue(claims());
      mocks.getUser.mockImplementation(async () => ({ data: { user: { id: userId, app_metadata: { heritage_role: "admin", heritage_capabilities: capabilities }, factors: [{ status: "verified" }] } }, error: null }));
      mocks.heritageTrafficAllowed.mockReturnValue(true);
      expect(await verifyPriceChange(v129().versionId), label).toMatchObject({ status: "ok", data: { change: { state: "failed" } } });
      expect(lookups(), label).toEqual(["active=true", "active=true", "active=false"]);
      expect(sim.count("POST", "/v1/prices"), label).toBe(postsBefore); // aucune création, ni pendant ni après
      expect((await registry.readActive())?.amountCents, label).toBe(11_900);
    });
  }

  it("every HTTP emission of an admin decision is preceded by its own online verification (no reusable decision)", async () => {
    const { sim, v129 } = await transportEngine();
    const emitted = sim.emissions.length;
    const before = mocks.getUser.mock.calls.length;
    const verificationsAtEmission: number[] = [];
    sim.during = () => { verificationsAtEmission.push(mocks.getUser.mock.calls.length); };
    await verifyPriceChange(v129().versionId);
    sim.during = null;
    // Deux lectures émises, chacune après une vérification en ligne distincte.
    expect(sim.emissions.length - emitted).toBe(2);
    expect(verificationsAtEmission[0]).toBeGreaterThan(before);
    expect(verificationsAtEmission[1]).toBeGreaterThan(verificationsAtEmission[0]);
  });

  it("pointer inspection: each read is rechecked; a revoked session emits nothing", async () => {
    const { sim } = await transportEngine();
    const emitted = sim.emissions.length;
    expect(await inspectPricePointer()).toMatchObject({ status: "ok", data: { status: "coherent" } });
    expect(sim.emissions.length - emitted).toBe(1);
    mocks.getClaims.mockReset();
    mocks.getClaims.mockResolvedValueOnce(claims()).mockResolvedValue(claims({ session_id: "a0000000-0000-4000-8000-0000000000ff" }));
    expect(await inspectPricePointer()).toMatchObject({ status: "denied" });
    expect(sim.emissions.length - emitted).toBe(1);
  });
});
