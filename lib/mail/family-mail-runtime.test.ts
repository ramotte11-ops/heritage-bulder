import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MailMessage, SendResult } from "./brevo";

const { createServiceRoleSupabaseClient, heritageTrafficAllowed } = vi.hoisted(() => ({
  createServiceRoleSupabaseClient: vi.fn(), heritageTrafficAllowed: vi.fn(() => true),
}));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient }));
vi.mock("@/lib/owner/deletion-recovery-gate", () => ({ heritageTrafficAllowed }));
const { SIGN_IN_RESERVE, confirmPublicationByMail, runFamilyMailPass, scheduledFamilyMail } = await import("./family-mail-runtime");
const { default: scheduled, config: schedule } = await import("../../netlify/functions-en-pause/family-mail.mjs");

const NOW = new Date("2026-12-28T18:00:00Z");
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const confirmation = (n: number) => ({
  memorial_id: uuid(n), mail_key: uuid(n + 500), email: `f${n}@example.com`, language: "fr", display_name: "Jeanne", slug: "9f3a1c7be204", accessible_until: null,
});
const digest = (n: number) => ({
  digest_id: uuid(n), mail_key: uuid(n + 900), email: `d${n}@example.com`, rhythm: "daily", first_received_at: NOW.toISOString(),
  memorials: [{ display_name: "Jeanne", language: "fr", condolences: 1, offerings: 0, stories: 0, photos: 0 }],
});

function world(options: { credits?: number | null; confirmations?: number; digests?: number; send?: (message: MailMessage) => SendResult; brokenMark?: boolean } = {}) {
  const waiting = {
    claim_publication_confirmations_v1: Array.from({ length: options.confirmations ?? 0 }, (_, n) => confirmation(n)),
    claim_family_digests_v1: Array.from({ length: options.digests ?? 0 }, (_, n) => digest(n)) as object[],
  };
  const marks: { name: string; args: Record<string, unknown> }[] = [];
  const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
    if (name in waiting) return { data: waiting[name as keyof typeof waiting].splice(0, args.p_limit as number), error: null };
    if (options.brokenMark) return { data: null, error: { code: "57014" } };
    marks.push({ name, args });
    return { data: "updated", error: null };
  });
  const send = vi.fn(async (message: MailMessage) => options.send?.(message) ?? ({ status: "sent", id: "m" } as SendResult));
  return {
    rpc, send, marks, waiting,
    deps: { config: { apiKey: "k", from: "a@b.fr", origin: "https://app.herelys.com" }, rpc, send, credits: async () => (options.credits === undefined ? 1000 : options.credits), now: () => NOW },
  };
}
const claimed = (rpc: ReturnType<typeof world>["rpc"], name: string) => rpc.mock.calls.filter(([called]) => called === name).length;

beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); vi.spyOn(console, "info").mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); createServiceRoleSupabaseClient.mockReset(); heritageTrafficAllowed.mockReturnValue(true); });

describe("09-Q — one scheduled pass", () => {
  it("sends each reserved mail once, with its own key, and records it", async () => {
    const { deps, send, marks } = world({ confirmations: 2, digests: 13 });
    const pass = await runFamilyMailPass(deps);
    expect(pass).toMatchObject({ confirmations: { sent: 2 }, digests: { sent: 13, refused: 0, unknown: 0 }, failed: false });
    expect(new Set(send.mock.calls.map(([message]) => message.key)).size).toBe(15);
    expect(send.mock.calls.every(([message]) => !message.to.includes(","))).toBe(true);
    expect(marks).toHaveLength(15);
    expect(marks[0]).toEqual({ name: "mark_publication_confirmation_v1", args: { p_memorial_id: uuid(0), p_mail_key: uuid(500), p_status: "sent", p_provider_message_id: "m" } });
  });

  it("nothing new: nothing sent", async () => {
    const { deps, send } = world();
    await expect(runFamilyMailPass(deps)).resolves.toMatchObject({ confirmations: { sent: 0 }, digests: { sent: 0 }, failed: false });
    expect(send).not.toHaveBeenCalled();
  });

  it("a low account keeps everything for the sign-in codes: nothing is even reserved", async () => {
    const { deps, rpc } = world({ credits: SIGN_IN_RESERVE, confirmations: 1, digests: 5 });
    await expect(runFamilyMailPass(deps)).resolves.toEqual({ confirmations: "deferred", digests: "deferred", failed: false });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("never goes below the reserve, confirmations first", async () => {
    const { deps, waiting } = world({ credits: SIGN_IN_RESERVE + 5, confirmations: 2, digests: 9 });
    await expect(runFamilyMailPass(deps)).resolves.toMatchObject({ confirmations: { sent: 2 }, digests: { sent: 3 } });
    expect(waiting.claim_family_digests_v1).toHaveLength(6);
  });

  it("an unknown quota defers everything: nobody can tell what is left for the sign-in codes", async () => {
    const { deps, rpc } = world({ credits: null, confirmations: 1, digests: 5 });
    await expect(runFamilyMailPass(deps)).resolves.toEqual({ confirmations: "deferred", digests: "deferred", failed: false });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("an account that refuses stops the pass", async () => {
    const { deps, rpc, marks } = world({ digests: 40, send: () => ({ status: "refused", stop: true }) });
    await expect(runFamilyMailPass(deps)).resolves.toMatchObject({ digests: { sent: 0, refused: 10, stopped: true } });
    expect(claimed(rpc, "claim_family_digests_v1")).toBe(1);
    expect(marks.every(({ args }) => args.p_status === "failed")).toBe(true);
  });

  it("an unknown outcome is not recorded: neither « sent » nor « failed »", async () => {
    const { deps, marks } = world({ confirmations: 1, send: () => ({ status: "unknown" }) });
    await expect(runFamilyMailPass(deps)).resolves.toMatchObject({ confirmations: { sent: 0, unknown: 1 } });
    expect(marks).toHaveLength(0);
  });

  it("one that cannot be recorded does not stop the others, and is not sent again in the pass", async () => {
    const { deps, send } = world({ digests: 3, brokenMark: true });
    await expect(runFamilyMailPass(deps)).resolves.toMatchObject({ digests: { sent: 3 }, failed: false });
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("no address and no name in the logs", async () => {
    const { deps } = world({ confirmations: 1, digests: 1, brokenMark: true });
    await runFamilyMailPass(deps);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/@example|Jeanne/);
  });
});

describe("09-Q — the switch", () => {
  const ON = { HERITAGE_FAMILY_MAIL: "enabled", BREVO_API_KEY: "k", HERITAGE_FAMILY_MAIL_FROM: "a@b.fr", NEXT_PUBLIC_SITE_URL: "https://app.herelys.com" } as unknown as NodeJS.ProcessEnv;

  it("off, half set or during a restoration: no database, no network", async () => {
    const doFetch = vi.spyOn(globalThis, "fetch");
    await expect(scheduledFamilyMail({} as NodeJS.ProcessEnv)).resolves.toBe("disabled");
    await expect(scheduledFamilyMail({ ...ON, BREVO_API_KEY: "" })).resolves.toBe("incomplete");
    await confirmPublicationByMail(uuid(1), {} as NodeJS.ProcessEnv);
    heritageTrafficAllowed.mockReturnValue(false);
    await expect(scheduledFamilyMail(ON)).resolves.toBe("recovery_locked");
    await confirmPublicationByMail(uuid(1), ON);
    expect(createServiceRoleSupabaseClient).not.toHaveBeenCalled();
    expect(doFetch).not.toHaveBeenCalled();
  });

  it("after a publication: this tribute only, and a failure stays silent for the family", async () => {
    const { rpc } = world({ confirmations: 1 });
    createServiceRoleSupabaseClient.mockReturnValue({ rpc });
    const doFetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) =>
      new Response(JSON.stringify(String(url).endsWith("/account") ? { plan: [{ type: "free", creditsType: "sendLimit", credits: 300 }] } : { messageId: "m" })));
    await confirmPublicationByMail(uuid(0), ON);
    expect(rpc.mock.calls[0]).toEqual(["claim_publication_confirmations_v1", expect.objectContaining({ p_memorial_id: uuid(0), p_limit: 1 })]);
    expect(doFetch).toHaveBeenCalledTimes(2);
    rpc.mockRejectedValueOnce(new Error("down"));
    await expect(confirmPublicationByMail(uuid(0), ON)).resolves.toBeUndefined();
  });

  it.each([[SIGN_IN_RESERVE], [null]])("after a publication, credits at %s: left to a later pass", async (credits) => {
    const { rpc } = world({ confirmations: 1 });
    createServiceRoleSupabaseClient.mockReturnValue({ rpc });
    const doFetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      credits === null ? new Response("", { status: 503 }) : new Response(JSON.stringify({ plan: [{ type: "free", creditsType: "sendLimit", credits }] })));
    await confirmPublicationByMail(uuid(0), ON);
    expect(rpc).not.toHaveBeenCalled();
    expect(doFetch).toHaveBeenCalledOnce();
  });

  it("runs in production only, every ten minutes so that a same-key retry always finds its moment", async () => {
    vi.stubEnv("HERITAGE_FAMILY_MAIL", "");
    for (const deploy of [{ context: "deploy-preview", published: true }, { context: "production", published: false }, { context: "production", published: true }]) {
      expect((await scheduled(new Request("https://x.test"), { deploy })).status).toBe(204);
    }
    expect(createServiceRoleSupabaseClient).not.toHaveBeenCalled();
    const minutes = schedule.schedule.split(" ")[0].split(",").map(Number);
    expect(minutes.map((minute, i) => (minutes[(i + 1) % 6] - minute + 60) % 60)).toEqual([10, 10, 10, 10, 10, 10]);
  });
});
