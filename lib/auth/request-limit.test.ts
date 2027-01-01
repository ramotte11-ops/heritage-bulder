import { beforeEach, describe, expect, it, vi } from "vitest";

const { rpc, get, env } = vi.hoisted(() => ({ rpc: vi.fn(), get: vi.fn(), env: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => ({ get })) }));
vi.mock("@/lib/supabase/env", () => ({ getSupabaseServiceRoleEnv: env }));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient: () => ({ rpc }) }));

const { networkOf, takeAuthRequest } = await import("./request-limit");
const DIGEST = /^[0-9a-f]{64}$/;

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: true, error: null });
  get.mockReset().mockReturnValue("203.0.113.7");
  env.mockReset().mockReturnValue({ serviceRoleKey: "test-only" });
});

describe("networkOf", () => {
  it.each([
    ["203.0.113.7", "203.0.113.7"],
    ["::ffff:203.0.113.7", "203.0.113.7"],
    ["2001:db8:1:2:aaaa:bbbb:cccc:dddd", "2001:db8:1:2"],
    ["2001:0DB8:0001:0002::1", "2001:db8:1:2"],
    ["2001:db8::1", "2001:db8:0:0"],
  ])("%s is the connection %s", (address, network) => expect(networkOf(address)).toBe(network));

  it.each([null, "", "unknown", "1.2.3", ":::", "2001:db8:zz::1", "203.0.113.7, 10.0.0.1"])("%s is no connection", (address) =>
    expect(networkOf(address)).toBeNull());
});

describe("takeAuthRequest", () => {
  it("sends digests only, the same for the same address however it is typed", async () => {
    expect(await takeAuthRequest("mail", " Famille@Example.com ")).toBe(true);
    await takeAuthRequest("mail", "famille@example.com");
    const [name, first] = rpc.mock.calls[0];
    expect(name).toBe("take_auth_request_v1");
    expect(first).toEqual({ p_kind: "mail", p_address: expect.stringMatching(DIGEST), p_network: expect.stringMatching(DIGEST) });
    expect(rpc.mock.calls[1][1]).toEqual(first);
    expect(get).toHaveBeenCalledWith("x-nf-client-connection-ip");
    expect(JSON.stringify(rpc.mock.calls)).not.toMatch(/famille|203\.0/i);
  });

  it("does not invent a connection", async () => {
    get.mockReturnValue(null);
    await takeAuthRequest("attempt", "famille@example.com");
    expect(rpc.mock.calls[0][1].p_network).toBeNull();
  });

  it("refuses when the database says the limit is reached", async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    expect(await takeAuthRequest("attempt", "famille@example.com")).toBe(false);
  });

  it.each([
    ["the function is missing", () => rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "famille@example.com" } })],
    ["the database does not answer", () => rpc.mockRejectedValue(new Error("famille@example.com"))],
    ["the server is not configured", () => env.mockImplementation(() => { throw new Error("missing"); })],
  ])("never locks a family out when %s, and logs no address", async (_case, arrange) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    arrange();
    expect(await takeAuthRequest("mail", "famille@example.com")).toBe(true);
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain("famille");
    log.mockRestore();
  });
});
