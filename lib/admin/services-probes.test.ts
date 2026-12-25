import { beforeEach, describe, expect, it, vi } from "vitest";
import { PaymentProviderError, type ProviderPrice } from "@/lib/commerce/stripe/provider";
import type { FetchLike } from "@/lib/memorial/video/hosting/mux-api";

const { createServiceRoleSupabaseClient } = vi.hoisted(() => ({ createServiceRoleSupabaseClient: vi.fn() }));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient }));

const { isOfficialSupabase, observe, probeDatabase, probeMedia, probePayment, probeSite, probeVideo } = await import("./services-probes");

const SITE = { NEXT_PUBLIC_SITE_URL: "https://site.test" };
const html = (status = 200) => new Response("<html>", { status, headers: { "content-type": "text/html; charset=utf-8" } });

describe("isOfficialSupabase", () => {
  it("accepts project B only, and a loopback outside production", () => {
    const is = (url: string | undefined, NODE_ENV = "production") => isOfficialSupabase({ NEXT_PUBLIC_SUPABASE_URL: url, NODE_ENV });

    expect(is("https://nudqzbdfnjzlnyffllgs.supabase.co")).toBe(true);
    expect(is("http://127.0.0.1:54321", "development")).toBe(true);
    for (const url of ["https://autre-projet.supabase.co", "https://nudqzbdfnjzlnyffllgs.supabase.co.evil.test", "http://127.0.0.1:1", "", undefined]) {
      expect(is(url)).toBe(false);
    }
  });
});

describe("observe", () => {
  const ok = { result: "answered", finding: { status: "green", explanation: "ok" } } as const;

  it("reports an incident after two silences, whether an error or no answer at all", async () => {
    const failing = vi.fn(async () => { throw new Error("secret detail"); });
    expect(await observe(failing, "incident")).toEqual({ status: "red", explanation: "incident" });
    expect(failing).toHaveBeenCalledTimes(2);

    const hanging = vi.fn(() => new Promise<never>(() => {}));
    expect(await observe(hanging, "incident", 10)).toEqual({ status: "red", explanation: "incident" });
    expect(hanging).toHaveBeenCalledTimes(2);
  });

  it("asks once when the answer is good, and is not reassured by a second attempt", async () => {
    const good = vi.fn(async () => ok);
    expect((await observe(good, "incident")).status).toBe("green");
    expect(good).toHaveBeenCalledTimes(1);

    const unsteady = vi.fn(async () => ok).mockRejectedValueOnce(new Error("lost") as never);
    expect((await observe(unsteady, "incident")).status).toBe("orange");
  });

  it("reports a slow answer as vigilance", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValueOnce(0).mockReturnValueOnce(3_000);
    expect(await observe(async () => ok, "incident")).toMatchObject({ status: "orange", explanation: expect.stringContaining("lente") });
    clock.mockRestore();
  });
});

describe("probeSite", () => {
  const probe = (home: () => Response, builder: () => Response) =>
    probeSite(SITE, async (url) => (new URL(url).pathname === "/" ? home() : builder()));

  it("reads the two public pages, without credentials", async () => {
    const doFetch = vi.fn<FetchLike>(async () => html());
    expect((await probeSite(SITE, doFetch)).status).toBe("green");
    expect(doFetch.mock.calls.map(([url]) => url)).toEqual(["https://site.test/", "https://site.test/creer"]);
    for (const [, init] of doFetch.mock.calls) {
      expect(init?.method).toBeUndefined();
      expect(init?.headers).toBeUndefined();
    }
  });

  it("accepts the home page leading to the family space, and no other redirect", async () => {
    const to = (location: string, status = 307) => () => new Response(null, { status, headers: { location } });
    expect((await probe(to("/owner"), html)).status).toBe("green");
    expect((await probe(to("https://site.test/owner"), html)).status).toBe("green");
    expect((await probe(to("https://ailleurs.test/owner"), html)).status).toBe("red");
    expect((await probe(to("/maintenance"), html)).status).toBe("red");
    expect((await probe(to("/owner", 302), html)).status).toBe("red");
    expect((await probe(html, to("/owner"))).status).toBe("red");
  });

  it("names what does not open", async () => {
    expect(await probe(html, () => html(500))).toMatchObject({ status: "red", explanation: expect.stringContaining("création d’un hommage ne s’ouvre pas") });
    expect((await probe(() => html(404), html)).status).toBe("red");
    expect((await probe(() => html(503), () => html(503))).status).toBe("red");
    expect((await probe(() => html(401), () => html(401))).status).toBe("orange");
    // A 200 that is not a page is not a working site.
    expect((await probe(() => Response.json({}), html)).status).toBe("red");
  });

  it("checks nothing without a known address", async () => {
    const doFetch = vi.fn();
    expect((await probeSite({}, doFetch)).status).toBe("grey");
    expect(doFetch).not.toHaveBeenCalled();
  });
});

describe("Supabase", () => {
  const database = (result: object) => {
    const abortSignal = vi.fn(async () => result);
    createServiceRoleSupabaseClient.mockReturnValue({ from: () => ({ select: () => ({ limit: () => ({ abortSignal }) }) }) });
  };
  const storage = (result: object) => createServiceRoleSupabaseClient.mockReturnValue({ storage: { getBucket: async () => result } });
  beforeEach(() => createServiceRoleSupabaseClient.mockReset());

  it("tells a readable database from a failing one", async () => {
    database({ data: [], error: null });
    expect((await probeDatabase()).status).toBe("green");
    database({ data: null, error: { message: "down" } });
    expect((await probeDatabase()).status).toBe("red");
  });

  it("requires the photo space to answer and to be private", async () => {
    storage({ data: { public: false }, error: null });
    expect((await probeMedia()).status).toBe("green");
    storage({ data: { public: true }, error: null });
    expect(await probeMedia()).toMatchObject({ status: "red", explanation: expect.stringContaining("public") });
    storage({ data: null, error: { message: "not found" } });
    expect((await probeMedia()).status).toBe("red");
  });
});

describe("probeVideo", () => {
  const ENV = {
    ...SITE, HERITAGE_VIDEO_HOSTING: "enabled", MUX_TOKEN_ID: "token-id", MUX_TOKEN_SECRET: "token-secret", MUX_WEBHOOK_SECRET: "w",
    MUX_SIGNING_KEY_ID: "k", MUX_SIGNING_KEY_PRIVATE: Buffer.from("PRIVATE KEY").toString("base64"),
  };

  it("contacts nobody when the service is off or incomplete", async () => {
    const doFetch = vi.fn();
    expect((await probeVideo({}, doFetch)).status).toBe("grey");
    expect((await probeVideo({ ...ENV, MUX_TOKEN_ID: "" }, doFetch)).status).toBe("red");
    expect(doFetch).not.toHaveBeenCalled();
  });

  it.each([[200, "green"], [401, "red"], [403, "red"], [429, "orange"], [500, "red"]])("reads a %i answer as %s", async (status, expected) => {
    const doFetch = vi.fn<FetchLike>(async () => Response.json({ data: [{ id: "private-asset" }] }, { status }));
    const finding = await probeVideo(ENV, doFetch);

    expect(finding.status).toBe(expected);
    expect(JSON.stringify(finding)).not.toMatch(/token-|private-asset|MUX/);
    for (const [url, init] of doFetch.mock.calls) {
      expect([init?.method, url]).toEqual(["GET", "https://api.mux.com/video/v1/assets?limit=1&page=1"]);
    }
  });
});

describe("probePayment", () => {
  const key = (mode: string) => `rk_${mode}_${"a".repeat(24)}`;
  const env = (mode: "test" | "live", extra = {}) => ({
    ...SITE, HERITAGE_COMMERCE_ENVIRONMENT: mode, STRIPE_RESTRICTED_KEY: key(mode), HERITAGE_CHECKOUT: "enabled",
    HERITAGE_CHECKOUT_PRICE_LOOKUP_KEY: "offre", HERITAGE_CHECKOUT_PRODUCT_ID: "prod_1",
    HERITAGE_STRIPE_WEBHOOK: "enabled", STRIPE_WEBHOOK_SECRET: `whsec_${"b".repeat(24)}`, ...extra,
  });
  const price = { active: true, productActive: true } as ProviderPrice;
  const reads = (retrievePrice: () => Promise<ProviderPrice>) => {
    const provider = { retrievePrice: vi.fn(retrievePrice), listCheckoutSessions: vi.fn(async () => ({ sessions: [], hasMore: false })) };
    return { provider, build: vi.fn(() => provider) };
  };

  it("contacts nobody when payment is off or incomplete", async () => {
    const { build } = reads(async () => price);
    expect((await probePayment({}, build)).status).toBe("grey");
    expect((await probePayment(env("live", { STRIPE_RESTRICTED_KEY: key("test") }), build)).status).toBe("red");
    expect(build).not.toHaveBeenCalled();
  });

  it("is green only when a real payment can be made and confirmed", async () => {
    const run = (e: Record<string, string>) => probePayment(e, reads(async () => price).build);

    expect((await run(env("live"))).status).toBe("green");
    expect(await run(env("test"))).toMatchObject({ status: "orange", explanation: expect.stringContaining("aucun paiement réel") });
    expect(await run(env("live", { HERITAGE_STRIPE_WEBHOOK: "" }))).toMatchObject({ status: "orange", explanation: expect.stringContaining("confirmations") });
    expect(await run(env("live", { HERITAGE_CHECKOUT: "" }))).toMatchObject({ status: "orange", explanation: expect.stringContaining("achats sont fermés") });
  });

  it("only lists the last minute when no price is configured", async () => {
    const { provider, build } = reads(async () => price);
    await probePayment(env("test", { HERITAGE_CHECKOUT: "" }), build);

    expect(provider.retrievePrice).not.toHaveBeenCalled();
    expect(provider.listCheckoutSessions).toHaveBeenCalledWith(expect.objectContaining({ limit: 1 }));
  });

  it.each([
    ["authentication", "red"], ["permission", "red"], ["server_error", "red"], ["network", "red"],
    ["rate_limited", "orange"], ["price_not_found", "orange"],
  ])("reads %s as %s", async (code, expected) => {
    const finding = await probePayment(env("live"), reads(async () => { throw new PaymentProviderError("definitive", code); }).build);
    expect(finding.status).toBe(expected);
    expect(JSON.stringify(finding)).not.toMatch(/rk_|whsec|prod_/);
  });

  it("reports an inactive offer", async () => {
    expect((await probePayment(env("live"), reads(async () => ({ ...price, active: false })).build)).status).toBe("orange");
  });
});
