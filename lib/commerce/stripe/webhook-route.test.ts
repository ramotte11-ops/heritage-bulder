import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/stripe/webhook/route";
import { commerceWebhookRuntime } from "./runtime";
import { WEBHOOK_MAX_BODY_BYTES } from "./webhook";

vi.mock("./runtime", () => ({ commerceWebhookRuntime: vi.fn() }));

const url = "https://example.invalid/api/stripe/webhook";

afterEach(() => vi.resetAllMocks());

describe("Stripe webhook HTTP body", () => {
  it("does not read the body while disabled", async () => {
    vi.mocked(commerceWebhookRuntime).mockReturnValue(null);
    const request = new Request(url, { method: "POST", body: "payload" });
    expect((await POST(request)).status).toBe(503);
    expect(request.bodyUsed).toBe(false);
  });

  it("preserves the original signed UTF-8 bytes, including whitespace", async () => {
    const handle = vi.fn(async () => ({ status: 200 as const }));
    vi.mocked(commerceWebhookRuntime).mockReturnValue({ handle });
    const body = '\n{ "note": "é" }\n';
    const request = new Request(url, { method: "POST", body, headers: { "stripe-signature": "test-signature" } });
    expect((await POST(request)).status).toBe(200);
    expect(handle).toHaveBeenCalledExactlyOnceWith(body, "test-signature");
  });

  it.each([undefined, "1"])("rejects oversized bytes with missing/false Content-Length (%s)", async (length) => {
    const handle = vi.fn(async () => ({ status: 200 as const }));
    vi.mocked(commerceWebhookRuntime).mockReturnValue({ handle });
    const body = "é".repeat(WEBHOOK_MAX_BODY_BYTES / 2 + 1);
    const headers = new Headers();
    if (length !== undefined) headers.set("content-length", length);
    expect((await POST(new Request(url, { method: "POST", body, headers }))).status).toBe(413);
    expect(handle).not.toHaveBeenCalled();
  });

  it("allows precisely the byte limit and rejects an invalid UTF-8 sequence before verification", async () => {
    const handle = vi.fn(async () => ({ status: 200 as const }));
    vi.mocked(commerceWebhookRuntime).mockReturnValue({ handle });
    expect((await POST(new Request(url, { method: "POST", body: "é".repeat(WEBHOOK_MAX_BODY_BYTES / 2) }))).status).toBe(200);
    expect((await POST(new Request(url, { method: "POST", body: new Uint8Array([0xff]) }))).status).toBe(400);
    expect(handle).toHaveBeenCalledTimes(1);
  });
});
