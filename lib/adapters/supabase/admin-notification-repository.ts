import type { SupabaseClient } from "@supabase/supabase-js";
import { parseNotificationPage, type NotificationCursor, type NotificationPage } from "@/lib/admin/notifications";

/**
 * SERVER ONLY. Mission 12-C.4-A — one RPC per method, never a table: the
 * journals behind these functions stay closed to `service_role`. The
 * administrator's id comes from the validated session, see
 * lib/admin/notifications-session.ts.
 */
export class SupabaseAdminNotificationRepository {
  constructor(private readonly client: SupabaseClient, private readonly adminAuthUserId: string) {}

  private async call(name: string, args: Record<string, unknown>): Promise<unknown> {
    const { data, error } = await this.client.rpc(name, { p_admin_auth_user_id: this.adminAuthUserId, ...args });
    if (error) throw error;
    return data;
  }

  async findPage(
    { limit, before, unreadOnly }: { limit: number; before: NotificationCursor | null; unreadOnly: boolean },
  ): Promise<NotificationPage> {
    return parseNotificationPage(await this.call("admin_notifications_read_v1", {
      p_limit: limit, p_before_at: before?.at ?? null, p_before_id: before?.id ?? null, p_unread_only: unreadOnly,
    }));
  }

  /** `false`: no such notification. */
  async markRead({ id, at }: NotificationCursor): Promise<boolean> {
    return (await this.call("admin_notifications_mark_read_v1", { p_id: id, p_at: at })) === true;
  }

  async markAllRead(seenAt: string): Promise<void> {
    await this.call("admin_notifications_mark_all_read_v1", { p_seen_at: seenAt });
  }
}
