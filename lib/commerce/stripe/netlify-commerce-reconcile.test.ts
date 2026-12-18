import { afterEach, describe, expect, it, vi } from "vitest";
import handler, { config } from "../../../netlify/functions/commerce-reconcile.mjs";
import { scheduledCommerceReconcile } from "./runtime";

vi.mock("./runtime", () => ({ scheduledCommerceReconcile: vi.fn() }));

const request = new Request("https://example.invalid", { method: "POST" });
const published = { deploy: { context: "production", published: true } };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe("commerce reconciliation Netlify entrypoint", () => {
  it("is scheduled every five minutes and never runs in live or an unknown environment", async () => {
    expect(config).toEqual({ schedule: "*/5 * * * *" });
    for (const environment of [undefined, "live", "other"]) {
      vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", environment);
      expect((await handler(request, published)).status).toBe(204);
    }
    expect(scheduledCommerceReconcile).not.toHaveBeenCalled();
  });

  it("never runs on a preview, a branch or an unpublished deploy", async () => {
    vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", "test");
    for (const context of ["deploy-preview", "branch-deploy"]) {
      expect((await handler(request, { deploy: { context, published: true } })).status).toBe(204);
    }
    expect((await handler(request, { deploy: { context: "production", published: false } })).status).toBe(204);
    expect(scheduledCommerceReconcile).not.toHaveBeenCalled();
  });

  it("lets the existing runtime enforce configuration and recovery gates", async () => {
    vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", "test");
    vi.mocked(scheduledCommerceReconcile)
      .mockResolvedValueOnce({ status: "disabled" })
      .mockResolvedValueOnce({ status: "recovery_locked" });
    expect((await handler(request, published)).status).toBe(204);
    expect((await handler(request, published)).status).toBe(503);
    expect(scheduledCommerceReconcile).toHaveBeenCalledTimes(2);
  });

  it("runs the existing worker with no request-derived configuration and leaves logs to the runtime", async () => {
    vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", "test");
    vi.mocked(scheduledCommerceReconcile).mockResolvedValueOnce({
      status: "ran", summary: {
        orders: 1, replayed: 0, inventories: 0, absenceProven: 0, absenceUntrusted: 0,
        expired: 0, events: 1, orphans: 0, budgetExhausted: false, stoppedBy: null,
      },
    });
    const response = await handler(request, published);
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(scheduledCommerceReconcile).toHaveBeenCalledExactlyOnceWith();
  });

  it("reports worker failure without leaking its contents", async () => {
    vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", "test");
    vi.mocked(scheduledCommerceReconcile).mockRejectedValueOnce(new Error("private provider details"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await handler(request, published);
    expect(response.status).toBe(500);
    expect(await response.text()).toBe("");
    expect(log).toHaveBeenCalledExactlyOnceWith("commerce_reconcile_failed");
  });
});
