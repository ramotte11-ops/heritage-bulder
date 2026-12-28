import { describe, expect, it, vi } from "vitest";
import { readBrevoCredits, sendBrevoMail } from "./brevo";
import { readFamilyMail } from "./family-mail-settings";

const config = { apiKey: "test-key", from: "bonjour@herelys.com" };
const message = { to: "famille@example.com", subject: "S", html: "<p>H</p>", text: "T", key: "22222222-2222-4222-8222-222222222222" };
const answer = (status: number, body?: unknown) => vi.fn<typeof fetch>(async () => new Response(body === undefined ? null : JSON.stringify(body), { status }));

describe("09-Q — sending through the existing Brevo API", () => {
  it("sends one message to one family, with its key where Brevo reads it", async () => {
    const doFetch = answer(201, { messageId: "<abc@smtp-relay>" });
    await expect(sendBrevoMail(config, message, doFetch)).resolves.toEqual({ status: "sent", id: "<abc@smtp-relay>" });
    const [url, init] = doFetch.mock.calls[0];
    expect(url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(JSON.parse(String(init?.body))).toEqual({
      sender: { name: "HERITAGE", email: config.from }, to: [{ email: message.to }],
      subject: "S", htmlContent: "<p>H</p>", textContent: "T", headers: { idempotencyKey: message.key },
    });
  });

  it.each([
    ["the same key again", 400, { code: "duplicate_parameter" }, { status: "sent", id: null }],
    ["a refused address", 400, { code: "invalid_parameter", message: "famille@example.com" }, { status: "refused", stop: false }],
    ["no credit left", 400, { code: "not_enough_credits" }, { status: "refused", stop: true }],
    ["payment required", 402, {}, { status: "refused", stop: true }],
    ["a refused key", 401, {}, { status: "refused", stop: true }],
    ["too many requests", 429, {}, { status: "refused", stop: true }],
    ["a provider failure", 502, undefined, { status: "unknown" }],
  ])("%s", async (_label, status, body, expected) => {
    await expect(sendBrevoMail(config, message, answer(status, body))).resolves.toEqual(expected);
  });

  it("no answer: unknown, never « refused »", async () => {
    await expect(sendBrevoMail(config, message, vi.fn(async () => { throw new DOMException("t", "TimeoutError"); }))).resolves.toEqual({ status: "unknown" });
  });

  it.each([
    ["free plan", 200, { plan: [{ type: "free", creditsType: "sendLimit", credits: 240 }] }, 240],
    ["two lines, SMS apart", 200, { plan: [{ type: "subscription", creditsType: "sendLimit", credits: 100 }, { type: "payAsYouGo", creditsType: "sendLimit", credits: 50 }, { type: "sms", creditsType: "sendLimit", credits: 9 }] }, 150],
    ["no credit announced", 200, { plan: [{ type: "subscription", creditsType: "sendLimit" }] }, null],
    ["an unknown shape", 200, { plan: "free" }, null],
    ["refused", 401, {}, null],
  ])("credits — %s", async (_label, status, body, expected) => {
    await expect(readBrevoCredits(config, answer(status, body))).resolves.toBe(expected);
  });

  it("is off, then incomplete, until everything is set", () => {
    const ready = { HERITAGE_FAMILY_MAIL: "enabled", BREVO_API_KEY: "k", HERITAGE_FAMILY_MAIL_FROM: "a@b.fr", NEXT_PUBLIC_SITE_URL: "https://app.herelys.com/x" };
    expect(readFamilyMail({ ...ready, HERITAGE_FAMILY_MAIL: undefined })).toEqual({ status: "off" });
    expect(readFamilyMail({ ...ready, HERITAGE_FAMILY_MAIL: "true" })).toEqual({ status: "off" });
    for (const name of ["BREVO_API_KEY", "HERITAGE_FAMILY_MAIL_FROM", "NEXT_PUBLIC_SITE_URL"]) {
      expect(readFamilyMail({ ...ready, [name]: "" })).toEqual({ status: "incomplete" });
    }
    expect(readFamilyMail(ready)).toEqual({ status: "ready", config: { apiKey: "k", from: "a@b.fr", origin: "https://app.herelys.com" } });
  });
});
