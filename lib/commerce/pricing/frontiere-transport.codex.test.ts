import Stripe from "stripe";
import { expect, it, vi } from "vitest";
import { MemoryRegistry } from "@/lib/commerce/pricing/memory-price-registry.test-support";
import { createPriceManager } from "@/lib/commerce/pricing/price-manager";
import { createStripeProvider } from "@/lib/commerce/stripe/stripe-provider";

it("revalide le droit entre les deux lectures HTTP de rapprochement à fenêtre close", async () => {
  const author = "00000000-0000-4000-8000-0000000000aa";
  const product = "prod_FixtureR1";
  const registry = new MemoryRegistry(() => "2026-12-09T10:00:00.000Z", author, product);
  registry.seedActive(11_900, "price_FixtureOld");
  const prepared = await registry.prepare({
    actor: author, requestId: "22222222-2222-4222-8222-222222222222",
    source: "create", amountCents: 12_900, productRef: product,
    stripePriceRef: null, reuseVersionId: null,
  });
  if (prepared.outcome === "refused") throw new Error("Initialisation impossible");
  const id = prepared.change.versionId;
  await registry.beginProviderRequest(id, author);
  await registry.recordProviderFailure(id, author, "unknown", "fixture_incertaine");
  registry.replayClosed = true;

  const observation = vi.spyOn(registry, "recordObservation");
  const providerFailure = vi.spyOn(registry, "recordProviderFailure");
  let authorized = true;
  const trace: string[] = [];
  const stub = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    expect(url.pathname).toBe("/v1/prices");
    expect(init?.method).toBe("GET");
    trace.push(`transport simulé active=${url.searchParams.get("active")} droit=${authorized}`);
    authorized = false;
    return new Response(JSON.stringify({ object: "list", data: [], has_more: false, url: "/v1/prices" }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  // Fetch est remplacé intégralement : aucun socket n'est ouvert.
  const provider = createStripeProvider({
    apiKey: "rk_test_FixtureSansReseau0000",
    httpClient: Stripe.createFetchHttpClient(stub),
  });
  const manager = createPriceManager({
    registry, provider, environment: "test", productId: product, pointerLookupKey: "fixture_pointer",
  });
  const result = await manager.synchronize(author, id, async () => {
    trace.push(`réautorisation ${authorized ? "accordée" : "refusée"}`);
    return authorized;
  });
  const target = registry.versions.get(id)?.state;
  const current = (await registry.readActive())?.amountCents;
  const resultWrites = observation.mock.calls.length + providerFailure.mock.calls.length;
  console.log(JSON.stringify({
    trace, result: result.status, reason: "reason" in result ? result.reason : null,
    target, current, resultWrites,
  }));
  expect(resultWrites).toBe(0);
  expect(target).toBe("provider_unknown");
  expect(current).toBe(11_900);
  expect(trace).not.toContain("transport simulé active=false droit=false");
});
