import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireAdminIdentityForRequest, rpc, createServiceRoleSupabaseClient } = vi.hoisted(() => {
  const rpc = vi.fn();
  return { requireAdminIdentityForRequest: vi.fn(), rpc, createServiceRoleSupabaseClient: vi.fn(() => ({ rpc })) };
});
vi.mock("./admin-session", () => ({ requireAdminIdentityForRequest, requireAdminForRequest: vi.fn() }));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient }));

const { loadNotificationPreview, loadNotifications, markAllNotificationsRead, markNotificationRead } = await import("./notifications-session");

const ADMIN = "11111111-1111-4111-8111-111111111111";
const AT = "2026-12-25T10:00:00.123456+00:00";
const cursor = { id: "created:0b8f3c1e-5a4d-4c2b-9e7f-112233445566", at: AT };
const EMPTY = { items: [], unread: 0, hasMore: false, startedAt: AT, readAt: AT };

describe("notifications administratives : accès", () => {
  beforeEach(() => {
    requireAdminIdentityForRequest.mockReset().mockResolvedValue({ status: "granted", adminAuthUserId: ADMIN });
    rpc.mockReset().mockResolvedValue({ data: EMPTY, error: null });
    createServiceRoleSupabaseClient.mockClear();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("refuse tout sans jamais construire l’accès à la base", async () => {
    requireAdminIdentityForRequest.mockResolvedValue({ status: "denied" });

    expect(await loadNotificationPreview()).toEqual({ status: "denied" });
    expect(await loadNotifications({ unreadOnly: false, before: null })).toEqual({ status: "denied" });
    expect(await markNotificationRead(cursor)).toBe(false);
    expect(await markAllNotificationsRead(AT)).toBe(false);
    expect(createServiceRoleSupabaseClient).not.toHaveBeenCalled();
  });

  it("nomme l’administrateur de la session, en un seul appel par lecture ou écriture", async () => {
    await loadNotificationPreview();
    await loadNotifications({ unreadOnly: true, before: cursor });
    rpc.mockResolvedValue({ data: true, error: null });
    expect(await markNotificationRead(cursor)).toBe(true);
    expect(await markAllNotificationsRead(AT)).toBe(true);

    const admin = { p_admin_auth_user_id: ADMIN };
    expect(rpc.mock.calls).toEqual([
      ["admin_notifications_read_v1", { ...admin, p_limit: 5, p_before_at: null, p_before_id: null, p_unread_only: false }],
      ["admin_notifications_read_v1", { ...admin, p_limit: 20, p_before_at: AT, p_before_id: cursor.id, p_unread_only: true }],
      ["admin_notifications_mark_read_v1", { ...admin, p_id: cursor.id, p_at: AT }],
      ["admin_notifications_mark_all_read_v1", { ...admin, p_seen_at: AT }],
    ]);
  });

  it("distingue une base sans la migration d’une panne, jamais un zéro", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } });
    expect(await loadNotificationPreview()).toEqual({ status: "unavailable" });
    rpc.mockResolvedValueOnce({ data: null, error: { code: "57014" } });
    expect(await loadNotificationPreview()).toEqual({ status: "error" });
    rpc.mockResolvedValueOnce({ data: null, error: null });
    expect(await loadNotificationPreview()).toEqual({ status: "error" });
    requireAdminIdentityForRequest.mockRejectedValueOnce(new Error("session"));
    expect(await loadNotificationPreview()).toEqual({ status: "error" });
  });

  it("n’annonce jamais une lecture qui n’a pas été enregistrée", async () => {
    rpc.mockResolvedValueOnce({ data: false, error: null });
    expect(await markNotificationRead(cursor)).toBe(false);
    rpc.mockResolvedValue({ data: null, error: { code: "57014" } });
    expect(await markNotificationRead(cursor)).toBe(false);
    expect(await markAllNotificationsRead(AT)).toBe(false);
  });
});
