"use server";

import { revalidatePath } from "next/cache";
import { isNotificationId, isTimestamp } from "@/lib/admin/notifications";
import { markAllNotificationsRead, markNotificationRead } from "@/lib/admin/notifications-session";

/**
 * Mission 12-C.4-A. Nothing but the reading administrator's own states is
 * written. The gate is in the session module; the form names a notification,
 * never an administrator.
 */
export type MarkState = "idle" | "failed";

function settled(done: boolean): MarkState {
  if (!done) return "failed";
  // The bell is on every administrative page.
  revalidatePath("/admin", "layout");
  return "idle";
}

export async function markNotificationReadAction(_: MarkState, form: FormData): Promise<MarkState> {
  const [id, at] = [form.get("id"), form.get("at")];
  return settled(isNotificationId(id) && isTimestamp(at) && await markNotificationRead({ id, at }));
}

export async function markAllNotificationsReadAction(_: MarkState, form: FormData): Promise<MarkState> {
  const seenAt = form.get("seenAt");
  return settled(isTimestamp(seenAt) && await markAllNotificationsRead(seenAt));
}
