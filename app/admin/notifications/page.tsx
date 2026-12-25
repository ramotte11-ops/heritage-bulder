import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminForRequest } from "@/lib/admin/admin-session";
import { parseNotificationCriteria } from "@/lib/admin/notifications";
import { AdminShell } from "../_components/AdminShell";
import { NotificationList, NotificationListLoading } from "./NotificationList";
import styles from "./notifications.module.css";

/** Mission 12-C.4-A — same gate and same 404 as the rest of the administration. */
export const dynamic = "force-dynamic";

export default async function AdminNotificationsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const gate = await requireAdminForRequest();
  if (gate.status !== "granted") notFound();

  const params = await searchParams;
  const criteria = parseNotificationCriteria(params);
  return (
    <AdminShell current="/admin/notifications" title="Notifications">
      <div className={styles.flow}>
        {criteria ? (
          <Suspense key={JSON.stringify(params)} fallback={<NotificationListLoading />}>
            <NotificationList criteria={criteria} />
          </Suspense>
        ) : (
          <p className={styles.empty} role="alert">
            Cette adresse n’est pas valide. <Link href="/admin/notifications" prefetch={false}>Afficher toutes les notifications</Link>
          </p>
        )}
      </div>
    </AdminShell>
  );
}
