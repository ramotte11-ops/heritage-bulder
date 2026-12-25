import Link from "next/link";
import { loadNotificationPreview } from "@/lib/admin/notifications-session";
import { unreadLabel } from "@/lib/admin/notifications";
import { MarkRead } from "../notifications/MarkRead";
import { viewOf } from "../notifications/labels";
import styles from "../notifications/notifications.module.css";
import { BellDisclosure } from "./BellDisclosure";
import { formatParisDate } from "./format-date";

/**
 * Mission 12-C.4-A — the bell of the common header: one read of the database
 * per page, streamed so that it never delays the page itself.
 */
export function BellPictogram({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15zM10 20.5a2.2 2.2 0 0 0 4 0" />
    </svg>
  );
}

export function NotificationBellLoading() {
  return <span className={styles.bellPlaceholder}><BellPictogram className={styles.bellIcon} /></span>;
}

const MESSAGES = {
  error: "Les notifications n’ont pas pu être lues. Rechargez la page dans quelques instants.",
  unavailable: "Les notifications ne sont pas encore en service sur cette base.",
};

export async function NotificationBell() {
  const outcome = await loadNotificationPreview();
  // Unreachable in practice: the page gate already ran.
  if (outcome.status === "denied") return null;

  if (outcome.status !== "ready") {
    return (
      <BellDisclosure className={styles.bell} summary={
        <summary aria-label="Notifications, information indisponible">
          <BellPictogram className={styles.bellIcon} />
          <span className={styles.counter} data-unknown aria-hidden="true">?</span>
        </summary>
      }>
        <div className={styles.panel}><p role="status">{MESSAGES[outcome.status]}</p></div>
      </BellDisclosure>
    );
  }

  const { items, unread, readAt } = outcome.value;
  const count = unreadLabel(unread);
  return (
    <BellDisclosure className={styles.bell} summary={
      <summary aria-label={unread === 0 ? "Notifications, aucune non lue" : `Notifications, ${count} non ${unread > 1 ? "lues" : "lue"}`}>
        <BellPictogram className={styles.bellIcon} />
        {unread > 0 ? <span className={styles.counter} aria-hidden="true">{count}</span> : null}
      </summary>
    }>
      <section className={styles.panel} aria-label="Dernières notifications">
        <h2>Dernières notifications</h2>
        {items.length === 0 ? <p className={styles.muted}>Aucune notification pour le moment.</p> : (
          <ul className={styles.preview}>
            {items.map(({ id, at, read, ...item }) => ({ id, at, read, ...viewOf(item) })).map(({ id, at, read, title, link, level }) => (
              <li key={id} data-read={read} data-level={level}>
                <Link href={link.href} prefetch={false}>
                  {read ? null : <span className={styles.srOnly}>Non lue : </span>}
                  {title}
                </Link>
                <time dateTime={at}>{formatParisDate(at)}</time>
              </li>
            ))}
          </ul>
        )}
        <div className={styles.panelActions}>
          <Link href="/admin/notifications" prefetch={false}>Voir toutes les notifications</Link>
          {unread > 0 ? <MarkRead scope="all" fields={{ seenAt: readAt }}>Tout marquer comme lu</MarkRead> : null}
        </div>
      </section>
    </BellDisclosure>
  );
}
