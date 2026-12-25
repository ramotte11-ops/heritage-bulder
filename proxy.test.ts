import { afterEach, describe, expect, it, vi } from "vitest";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { config, proxy } from "./proxy";

const refresh = vi.hoisted(() => vi.fn(async () => (await import("next/server")).NextResponse.next()));
vi.mock("@/lib/supabase/proxy-session", () => ({ updateSupabaseSession: refresh }));
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

/**
 * Builder continuity mission — the session-refresh perimeter. Asserted
 * with Next.js's own matcher implementation (not a hand-rolled regex),
 * so this fails if a route that reads the session silently falls out of
 * the refresh again. The installed next@16.3.3 still exports this helper
 * under its pre-rename name (`unstable_doesMiddlewareMatch`); the bundled
 * proxy.md already documents it as `unstable_doesProxyMatch`.
 */
function matches(url: string): boolean {
  return unstable_doesMiddlewareMatch({ config, url });
}

describe("proxy matcher", () => {
  it.each([
    "/activate",
    "/builder/11111111-1111-4111-8111-111111111111",
    "/owner",
    "/login",
    "/auth/callback",
    "/admin",
    "/brouillon/reprise",
    "/brouillon/sauvegarder",
  ])("refreshes the session for %s", async (url) => {
    expect(matches(url)).toBe(true);
    await proxy(new NextRequest(`https://heritage.test${url}`));
    expect(refresh).toHaveBeenCalledOnce();
  });

  it.each(["/", "/creer", "/pilote/builder-invite"])("covers %s for maintenance without refreshing a session", async (url) => {
    expect(matches(url)).toBe(true);
    expect((await proxy(new NextRequest(`https://heritage.test${url}`))).status).toBe(200);
    expect(refresh).not.toHaveBeenCalled();
  });

  it.each(["/", "/owner", "/admin", "/api/mux/webhook"])("blocks %s before routing when the release proof is missing", async (url) => {
    vi.stubEnv("HERITAGE_RECOVERY_INCIDENT", "e09cd9bc-234b-4790-a691-51e642fc9dd9");
    const request = new NextRequest(`https://heritage.test${url}`, { method: url.startsWith("/api") ? "POST" : "GET" });
    expect(matches(url)).toBe(true);
    const result = await proxy(request);
    expect(result.status).toBe(503);
    expect(result.headers.get("cache-control")).toBe("no-store");
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("R-2 — the payment reference survives a new sign-in", () => {
  const cookie = async (url: string) => (await proxy(new NextRequest(url))).headers.get("set-cookie");

  it("is kept for the return page only, out of reach of scripts, for an hour", async () => {
    const kept = await cookie("https://heritage.test/owner/commerce/retour?session_id=cs_test_Abc");
    expect(kept).toMatch(/^heritage_commerce_return=cs_test_Abc; Path=\/;.*Max-Age=3600;.*Secure; HttpOnly; SameSite=lax$/);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it.each([
    "/owner/commerce/retour",
    "/owner/commerce/retour?session_id=forged%3B%20Path%3D/",
    "/owner?session_id=cs_test_Abc",
    "/hommage/x?session_id=cs_test_Abc",
  ])("nothing is kept for %s", async (url) => {
    expect(await cookie(`https://heritage.test${url}`)).toBeNull();
  });
});

describe("10-C.1-I — Stripe webhook during a Chef 11 recovery", () => {
  it("is covered by the proxy and refused (503, no-store) until the signed release: Stripe retries, nothing is applied", async () => {
    expect(matches("/api/stripe/webhook")).toBe(true);
    vi.stubEnv("HERITAGE_RECOVERY_INCIDENT", "11111111-1111-4111-8111-111111111111");
    const response = await proxy(new NextRequest("https://heritage.test/api/stripe/webhook", { method: "POST", body: "{}" }));
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(refresh).not.toHaveBeenCalled();
  });
});
