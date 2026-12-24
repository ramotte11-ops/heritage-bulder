import { beforeEach, describe, expect, it, vi } from "vitest";

const { getAuthenticatedUser, previewGuestDraftSave, startGuestDraftTransfer, commitGuestDraftTransfer } = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  previewGuestDraftSave: vi.fn(),
  startGuestDraftTransfer: vi.fn(),
  commitGuestDraftTransfer: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/session", () => ({ getAuthenticatedUser }));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient: () => ({}) }));
vi.mock("@/lib/guest-draft/guest-draft-transfer", () => ({
  previewGuestDraftSave,
  startGuestDraftTransfer,
  commitGuestDraftTransfer,
  recordGuestTransferPhoto: vi.fn(),
}));

const actions = await import("./actions");
const CASES = [
  ["preview", actions.previewGuestDraftSaveAction, previewGuestDraftSave],
  ["begin", actions.beginGuestDraftTransferAction, startGuestDraftTransfer],
  ["commit", actions.commitGuestDraftTransferAction, commitGuestDraftTransfer],
] as const;

beforeEach(() => {
  vi.clearAllMocks();
  getAuthenticatedUser.mockResolvedValue({ id: "B", email: "b@example.test" });
});

describe("UX-F (F09) — a page left open by A never saves in B's account", () => {
  it.each(CASES)("%s: the account shown must be the one signed in", async (_, action, domain) => {
    await action({}, "A");
    expect(domain.mock.calls[0][1]).toBeNull();
    await action({}, "B");
    expect(domain.mock.calls[1][1]).toMatchObject({ id: "B" });
    // A page older than this rule names no account: refused too, nothing lost.
    await (action as (draft: unknown) => Promise<unknown>)({});
    expect(domain.mock.calls[2][1]).toBeNull();
  });
});
