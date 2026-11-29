import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readPremiumTermActivation } from "./premium-term-activation";

function client(result: { error: unknown } | Error) {
  const limit = vi.fn(async () => {
    if (result instanceof Error) throw result;
    return { data: [], ...result };
  });
  const eq = vi.fn(() => ({ limit }));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));
  return { client: { from } as unknown as SupabaseClient, from, select, eq };
}

describe("readPremiumTermActivation — 06-F term in service?", () => {
  it("reads only memorials.complete_until for this memorial (read-only probe)", async () => {
    const probe = client({ error: null });
    await expect(readPremiumTermActivation(probe.client, "memorial-a")).resolves.toBe("active");
    expect(probe.from).toHaveBeenCalledWith("memorials");
    expect(probe.select).toHaveBeenCalledWith("complete_until");
    expect(probe.eq).toHaveBeenCalledWith("id", "memorial-a");
  });

  it("missing column (06-F migration not applied) → inactive", async () => {
    const probe = client({ error: { code: "42703", message: "column memorials.complete_until does not exist" } });
    await expect(readPremiumTermActivation(probe.client, "memorial-a")).resolves.toBe("inactive");
  });

  it("any other error or a thrown read fails closed → inactive", async () => {
    await expect(readPremiumTermActivation(client({ error: { code: "PGRST301", message: "x" } }).client, "m")).resolves.toBe("inactive");
    await expect(readPremiumTermActivation(client(new Error("network")).client, "m")).resolves.toBe("inactive");
  });
});
