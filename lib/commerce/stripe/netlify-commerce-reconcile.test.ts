import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import handler, { config } from "../../../netlify/functions/commerce-reconcile.mjs";
import { scheduledCommerceReconcile } from "./runtime";
import { scheduledPartnerReconcile } from "@/lib/partners/runtime";
import { scheduledJournalRecovery } from "@/lib/premium-journal/runtime";

vi.mock("./runtime", () => ({ scheduledCommerceReconcile: vi.fn() }));
vi.mock("@/lib/partners/runtime", () => ({ scheduledPartnerReconcile: vi.fn() }));
vi.mock("@/lib/premium-journal/runtime", () => ({ scheduledJournalRecovery: vi.fn() }));

const request = new Request("https://example.invalid", { method: "POST" });
const published = { deploy: { context: "production", published: true } };

beforeEach(() => {
  vi.mocked(scheduledJournalRecovery).mockResolvedValue({ status: "disabled" });
  vi.mocked(scheduledCommerceReconcile).mockResolvedValue({ status: "disabled" });
  vi.mocked(scheduledPartnerReconcile).mockResolvedValue({ status: "disabled" });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe("commerce reconciliation Netlify entrypoint", () => {
  it("is scheduled every five minutes and never runs in an unknown environment", async () => {
    expect(config).toEqual({ schedule: "*/5 * * * *" });
    for (const environment of [undefined, "", "LIVE", "other"]) {
      vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", environment);
      expect((await handler(request, published)).status).toBe(204);
    }
    expect(scheduledCommerceReconcile).not.toHaveBeenCalled();
  });

  it.each(["test", "live"])("hands %s over to the runtime, whose own switch and key checks decide", async (environment) => {
    vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", environment);
    expect((await handler(request, published)).status).toBe(204);
    expect(scheduledCommerceReconcile).toHaveBeenCalledExactlyOnceWith();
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

  it("runs the S2 journal recovery on the published production deploy only, isolated from commerce", async () => {
    vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", "");
    expect((await handler(request, { deploy: { context: "deploy-preview", published: true } })).status).toBe(204);
    expect(scheduledJournalRecovery).not.toHaveBeenCalled();

    vi.mocked(scheduledJournalRecovery).mockResolvedValueOnce({ status: "recovery_locked" });
    expect((await handler(request, published)).status).toBe(503);
    expect(scheduledCommerceReconcile).not.toHaveBeenCalled();

    vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", "test");
    vi.mocked(scheduledJournalRecovery).mockRejectedValueOnce(new Error("private blob details"));
    vi.mocked(scheduledCommerceReconcile).mockResolvedValueOnce({ status: "disabled" });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await handler(request, published);
    expect(response.status).toBe(500);
    expect(await response.text()).toBe("");
    expect(log).toHaveBeenCalledExactlyOnceWith("premium_journal_recovery_failed");
    expect(scheduledCommerceReconcile).toHaveBeenCalledExactlyOnceWith();
    expect(scheduledJournalRecovery).toHaveBeenCalledTimes(2);
  });

  it("QG-QUAL-01 — runs both stages together, so neither takes the other's time", async () => {
    vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", "test");
    let finish!: (result: { status: "disabled" }) => void;
    vi.mocked(scheduledJournalRecovery).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const running = handler(request, published);
    expect(scheduledCommerceReconcile).toHaveBeenCalledOnce();
    finish({ status: "disabled" });
    expect((await running).status).toBe(204);
  });

  it("QG-QUAL-01 — answers by itself before the platform cuts it, and says so", async () => {
    vi.useFakeTimers();
    try {
      vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", "test");
      vi.mocked(scheduledJournalRecovery).mockReturnValueOnce(new Promise(() => {}));
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const running = handler(request, published);
      await vi.advanceTimersByTimeAsync(13_000);
      expect((await running).status).toBe(500);
      expect(log).toHaveBeenCalledExactlyOnceWith("commerce_reconcile_time_limit");
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it("S2-R1 — un balayage à l'énumération incomplète n'est jamais un passage réussi", async () => {
    vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", "live");
    vi.mocked(scheduledJournalRecovery).mockResolvedValueOnce({ status: "incomplete" } as never);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await handler(request, published)).status).toBe(500);
    expect(log).toHaveBeenCalledExactlyOnceWith("premium_journal_sweep_incomplete");
  });

  it("finalisation S2 — drapeau posé sans export attesté actif : jamais un passage réussi, rien n'est balayé", async () => {
    vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", "live");
    vi.mocked(scheduledJournalRecovery).mockResolvedValueOnce({ status: "not_activated" });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await handler(request, published)).status).toBe(500);
    expect(log).toHaveBeenCalledExactlyOnceWith("premium_journal_not_activated");
  });

  it("INFLUENCE-01 — le rattrapage des commissions est isolé du paiement et du journal", async () => {
    vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", "test");
    vi.mocked(scheduledPartnerReconcile).mockRejectedValueOnce(new Error("private partner details"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await handler(request, published)).status).toBe(500);
    expect(log).toHaveBeenCalledExactlyOnceWith("partner_reconcile_failed");
    expect(scheduledCommerceReconcile).toHaveBeenCalledOnce();
    expect(scheduledJournalRecovery).toHaveBeenCalledOnce();
    vi.mocked(scheduledPartnerReconcile).mockResolvedValueOnce({ status: "ran", failed: 0 });
    expect((await handler(request, published)).status).toBe(204);
    await handler(request, { deploy: { context: "deploy-preview", published: false } });
    expect(scheduledPartnerReconcile).toHaveBeenCalledTimes(2);
  });
});
