import { describe, expect, it, vi } from "vitest";
import { generateActivationKey } from "./activation-key";
import { createPremiumKeyConversion, parseTributeState, type PremiumKeyConversionPort } from "./premium-key-conversion";
import { tributeStage } from "./key-conversion-view";

const owner = { ownerId: "4b8f2c1e-7d0a-4c55-9e1b-3f6a2d9c8e71", authUserId: "0c7e5a3b-1f2d-4e6a-8b9c-5d4e3f2a1b0c" };
const memorial = "9dc4284c-262b-4980-a56e-6634af22b31c";
const attempt = "1f0e2d3c-4b5a-4678-9abc-def012345678";
const state = {
  accessLevel: "complet", status: "published", everPublished: true, publiclyVisible: false, withdrawn: true,
  pendingPublication: false, convertedAt: "2026-12-16T10:00:00.000Z", completeStartedAt: "2026-12-16T10:00:00.000Z",
  completeUntil: "2036-12-16T10:00:00.000Z",
};

function setup(answer: unknown = { outcome: "converted", state }, allowed = true, traffic = true) {
  const port: PremiumKeyConversionPort = { preview: vi.fn().mockResolvedValue(answer), convert: vi.fn().mockResolvedValue(answer) };
  const rateLimiter = { recordAttempt: vi.fn().mockResolvedValue({ allowed, retryAfterSeconds: allowed ? 0 : 120 }) };
  const service = createPremiumKeyConversion({ port, rateLimiter, trafficAllowed: () => traffic });
  return { port, rateLimiter, service };
}

describe("premium key conversion (14-T2)", () => {
  it("sends only the key's hash, with the session identities, and reads the real state back", async () => {
    const { rawKey, hash } = generateActivationKey();
    const { port, service } = setup();
    const result = await service.convert(owner, memorial, rawKey, attempt);
    expect(result).toEqual({ kind: "converted", state: parseTributeState(state) });
    expect(port.convert).toHaveBeenCalledWith({ ...owner, memorialId: memorial, keyHash: hash, attemptId: attempt });
    expect(JSON.stringify((port.convert as ReturnType<typeof vi.fn>).mock.calls)).not.toContain(rawKey);
  });

  it("preview is a read: it never calls the consumption", async () => {
    const { rawKey } = generateActivationKey();
    const { port, service } = setup({ outcome: "eligible", keyExpiresAt: "2027-12-16T10:00:00+00:00", state: { ...state, accessLevel: "avis" } });
    const result = await service.preview(owner, memorial, rawKey);
    expect(result).toMatchObject({ kind: "eligible", keyExpiresAt: "2027-12-16T10:00:00.000Z" });
    expect(port.convert).not.toHaveBeenCalled();
  });

  it("refuses a malformed key before any database call or rate-limit count", async () => {
    const { port, rateLimiter, service } = setup();
    await expect(service.convert(owner, memorial, "HH1-NOPE", attempt)).resolves.toEqual({ kind: "invalid_key" });
    expect(rateLimiter.recordAttempt).not.toHaveBeenCalled();
    expect(port.convert).not.toHaveBeenCalled();
  });

  it("counts every key attempt in the shared /activate limiter and stops when exhausted", async () => {
    const { rawKey } = generateActivationKey();
    const { port, rateLimiter, service } = setup(undefined, false);
    await expect(service.preview(owner, memorial, rawKey)).resolves.toEqual({ kind: "rate_limited", retryAfterSeconds: 120 });
    expect(rateLimiter.recordAttempt).toHaveBeenCalledWith(owner.authUserId);
    expect(port.preview).not.toHaveBeenCalled();
  });

  it("does nothing during a non-released restoration", async () => {
    const { rawKey } = generateActivationKey();
    const { port, service } = setup(undefined, true, false);
    await expect(service.convert(owner, memorial, rawKey, attempt)).resolves.toEqual({ kind: "unavailable" });
    expect(port.convert).not.toHaveBeenCalled();
  });

  it("rejects forged identifiers and attempt ids", async () => {
    const { rawKey } = generateActivationKey();
    const { port, service } = setup();
    await expect(service.convert({ ...owner, ownerId: "x" }, memorial, rawKey, attempt)).resolves.toMatchObject({ kind: "refused" });
    await expect(service.convert(owner, "../x", rawKey, attempt)).resolves.toMatchObject({ kind: "refused" });
    await expect(service.convert(owner, memorial, rawKey, "nope")).resolves.toMatchObject({ kind: "refused" });
    expect(port.convert).not.toHaveBeenCalled();
  });

  it("maps every database refusal to a closed reason; an unknown answer is never a success", async () => {
    const { rawKey } = generateActivationKey();
    for (const [outcome, reason] of [
      ["key_invalid", "key_refused"], ["key_expired", "key_expired"], ["key_pending", "key_pending"], ["key_held", "key_pending"],
      ["already_premium", "already_premium"], ["not_recoverable", "not_recoverable"], ["memorial_closed", "memorial_closed"],
      ["deletion_pending", "deletion_pending"], ["email_unverified", "email_unverified"],
      ["payment_in_progress", "payment_in_progress"], ["refused", "refused"],
      ["authority_required", "authority_required"], ["conversion_pending", "conversion_pending"],
    ] as const) {
      const { service } = setup({ outcome });
      await expect(service.convert(owner, memorial, rawKey, attempt)).resolves.toEqual({ kind: "refused", reason, state: null });
    }
    for (const answer of [null, "converted", { outcome: "converted" }, { outcome: "converted", state: { accessLevel: "x" } }, { outcome: "eligible", state }, { outcome: "granted" }]) {
      const { service } = setup(answer);
      await expect(service.convert(owner, memorial, rawKey, attempt)).resolves.toEqual({ kind: "unavailable" });
    }
  });

  it("a database or network failure is reported as unavailable, never as converted", async () => {
    const { rawKey } = generateActivationKey();
    const { port, service } = setup();
    (port.convert as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("network"));
    await expect(service.convert(owner, memorial, rawKey, attempt)).resolves.toEqual({ kind: "unavailable" });
  });
});

describe("tribute stage after conversion", () => {
  it("names the real state: draft, online, private after expiry, withdrawn, offline editing", () => {
    expect(tributeStage({ everPublished: false, publiclyVisible: false, withdrawn: false, status: "draft" })).toBe("draft");
    expect(tributeStage({ everPublished: true, publiclyVisible: true, withdrawn: false, status: "published" })).toBe("online");
    expect(tributeStage({ everPublished: true, publiclyVisible: false, withdrawn: false, status: "published" })).toBe("private_after_expiry");
    expect(tributeStage({ everPublished: true, publiclyVisible: false, withdrawn: true, status: "published" })).toBe("withdrawn");
    expect(tributeStage({ everPublished: true, publiclyVisible: false, withdrawn: false, status: "editing" })).toBe("offline_editing");
  });
});
