import { unstable_rethrow } from "next/navigation";
import { cache } from "react";
import { SupabaseAdminNotificationRepository } from "@/lib/adapters/supabase/admin-notification-repository";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { requireAdminIdentityForRequest } from "./admin-session";
import { reading, type Reading } from "./dashboard-session";
import { PAGE_SIZE, PREVIEW_SIZE, type NotificationCriteria, type NotificationCursor, type NotificationPage } from "./notifications";

/**
 * SERVER ONLY. Mission 12-C.4-A — the only way into the notifications. The
 * gate is inside every entry point, and the read states are those of the
 * administrator it names: no caller can supply another one.
 */
export type NotificationsOutcome = { status: "denied" } | Reading<NotificationPage>;

/** Resolved once per page rendering, where the bell and the list both need it. */
const identity = cache(() => requireAdminIdentityForRequest());

/** `unavailable`: the migration is not applied to this database. */
async function withRepository<T>(
  name: string,
  use: (repository: SupabaseAdminNotificationRepository) => Promise<T>,
): Promise<{ status: "denied" } | Reading<T>> {
  let gate;
  try {
    gate = await identity();
  } catch (error) {
    unstable_rethrow(error);
    // The bell is on every page: it must not take the page down with it.
    console.error("Admin read failed:", name, "session");
    return { status: "error" };
  }
  if (gate.status !== "granted") return { status: "denied" };
  const { adminAuthUserId } = gate;
  return reading(name, () => use(new SupabaseAdminNotificationRepository(createServiceRoleSupabaseClient(), adminAuthUserId)));
}

export const loadNotifications = ({ unreadOnly, before }: NotificationCriteria): Promise<NotificationsOutcome> =>
  withRepository("notifications", (repository) => repository.findPage({ limit: PAGE_SIZE, before, unreadOnly }));

export const loadNotificationPreview = (): Promise<NotificationsOutcome> =>
  withRepository("notification preview", (repository) => repository.findPage({ limit: PREVIEW_SIZE, before: null, unreadOnly: false }));

export async function markNotificationRead(notification: NotificationCursor): Promise<boolean> {
  const outcome = await withRepository("notification read state", (repository) => repository.markRead(notification));
  return outcome.status === "ready" && outcome.value;
}

export async function markAllNotificationsRead(seenAt: string): Promise<boolean> {
  return (await withRepository("notification read states", (repository) => repository.markAllRead(seenAt))).status === "ready";
}
