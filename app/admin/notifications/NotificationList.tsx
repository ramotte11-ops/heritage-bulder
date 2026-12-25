import Link from "next/link";
import { notificationsHref, unreadLabel, type NotificationCriteria } from "@/lib/admin/notifications";
import { loadNotifications } from "@/lib/admin/notifications-session";
import { formatParisDate } from "../_components/format-date";
import { ReadingNotice } from "../_components/ReadingNotice";
import { MarkRead } from "./MarkRead";
import { viewOf } from "./labels";
import styles from "./notifications.module.css";

function unreadSentence(unread: number): string {
  if (unread === 0) return "Toutes les notifications sont lues.";
  return unread === 1 ? "1 notification non lue." : `${unreadLabel(unread)} notifications non lues.`;
}

export function NotificationListLoading() {
  return <p className={styles.muted} role="status">Lecture des notifications…</p>;
}

export async function NotificationList({ criteria }: { criteria: NotificationCriteria }) {
  const outcome = await loadNotifications(criteria);
  // Unreachable in practice: the page gate already ran.
  if (outcome.status === "denied") return <p role="alert">Accès refusé.</p>;
  if (outcome.status !== "ready") return <ReadingNotice status={outcome.status} />;

  const { items, unread, hasMore, startedAt, readAt } = outcome.value;
  const { unreadOnly, before } = criteria;
  const last = items.at(-1);
  return (
    <>
      <div className={styles.overview}>
        <h2>{unreadSentence(unread)}</h2>
        {unread > 0 ? <MarkRead scope="all" fields={{ seenAt: readAt }}>Tout marquer comme lu</MarkRead> : null}
      </div>
      <nav className={styles.filters} aria-label="Notifications affichées">
        {[["Toutes", false], ["Non lues", true]].map(([label, only]) => (
          <Link
            key={String(label)}
            href={notificationsHref({ unreadOnly: Boolean(only), before: null })}
            prefetch={false}
            aria-current={only === unreadOnly ? "true" : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>

      {items.length === 0 ? (
        <p className={styles.empty}>
          {before ? "Aucune notification plus ancienne." : unreadOnly ? "Aucune notification non lue." : "Aucune notification pour le moment."}
        </p>
      ) : (
        <ul className={styles.list}>
          {items.map((item) => {
            const { id, at, read } = item;
            const { title, detail, link, level, contact } = viewOf(item);
            const titleId = `titre-${id}`;
            return (
              <li key={id} data-read={read} data-level={level}>
                <div className={styles.facts}>
                  <h3 id={titleId}>{title}{read ? null : <span className={styles.badge}>Non lue</span>}</h3>
                  <p>{detail}</p>
                  {contact ? <p>Responsable technique : {contact}</p> : null}
                  <time dateTime={at}>{contact ? "Détecté le " : null}{formatParisDate(at)}</time>
                </div>
                <div className={styles.itemActions}>
                  <Link href={link.href} prefetch={false} aria-describedby={titleId}>{link.label}</Link>
                  {read ? null : <MarkRead scope="one" fields={{ id, at }} describedBy={titleId}>Marquer comme lue</MarkRead>}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {before || hasMore ? (
        <nav className={styles.pagination} aria-label="Pages de l’historique">
          {before ? <Link href={notificationsHref({ unreadOnly, before: null })} prefetch={false}>Revenir aux plus récentes</Link> : <span />}
          {hasMore && last ? (
            <Link href={notificationsHref({ unreadOnly, before: { at: last.at, id: last.id } })} prefetch={false} rel="next">Plus anciennes</Link>
          ) : null}
        </nav>
      ) : null}
      <p className={styles.muted}>Notifications en service depuis le {formatParisDate(startedAt)}. L’activité antérieure n’y figure pas.</p>
    </>
  );
}
