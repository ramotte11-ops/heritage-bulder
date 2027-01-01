import { SERVICE_IDS, type ServiceId } from "./services-health";

/**
 * Mission 12-C.4-A — administrative notifications, as pure functions.
 *
 * A notification is a fact the engines already recorded, named by the
 * database (supabase/migrations/20261225090000_chef12_admin_notifications.sql):
 * a nature, a memorial and a date. No name, address, content, amount, Stripe
 * reference or key.
 */
const DETAILS = {
  created: ["free"],
  published: ["free", "premium"],
  purchase: ["granted", "to_check"],
  conversion: ["admin", "payment", "test_payment"],
  key_activated: ["new_memorial", "converted", "held"],
  // 12-C.4-B, supabase/migrations/20261225100000_chef12_technical_watch.sql
  alert: ["vigilance", "incident", "resolved", "stopped"],
  // 07-MUSIQUE, supabase/migrations/20270101100000_chef07_music_notifications.sql
  music_report: ["received"],
  music_traffic: ["memorial_listens", "memorial_ceiling", "site_listens", "site_ceiling"],
} as const;

export type NotificationKind = keyof typeof DETAILS;
export type NotificationNature = { [K in NotificationKind]: `${K}:${(typeof DETAILS)[K][number]}` }[NotificationKind];

export interface AdminNotification {
  id: string;
  nature: NotificationNature;
  /** What it is about: a memorial (none for a music total of the whole site), or a service for a technical alert. */
  subject: { memorialId: string | null } | { service: ServiceId; explanation: string };
  /** Exactly as the database wrote it: a JavaScript date would lose its microseconds. */
  at: string;
  read: boolean;
}

export interface NotificationCursor { at: string; id: string }

export interface NotificationPage {
  items: AdminNotification[];
  /** Capped by the database, see `UNREAD_CAP`. */
  unread: number;
  hasMore: boolean;
  /** Nothing earlier is ever notified. */
  startedAt: string;
  /** What "mark all as read" may cover: nothing later than what was displayed. */
  readAt: string;
}

export const PAGE_SIZE = 20;
export const PREVIEW_SIZE = 5;
const UNREAD_CAP = 100;

export function unreadLabel(unread: number): string {
  return unread >= UNREAD_CAP ? `${UNREAD_CAP - 1}+` : String(unread);
}

const ID = /^(?:created|key|published|purchase|conversion|vigilance|incident|closed|music|listens|ceiling):[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

export const isNotificationId = (value: unknown): value is string => typeof value === "string" && ID.test(value);
export const isTimestamp = (value: unknown): value is string =>
  typeof value === "string" && TIMESTAMP.test(value) && !Number.isNaN(Date.parse(value));

function natureOf(kind: unknown, detail: unknown): NotificationNature | null {
  const details: readonly unknown[] | undefined = Object.hasOwn(DETAILS, String(kind)) ? DETAILS[kind as NotificationKind] : undefined;
  return details?.includes(detail) ? (`${kind}:${detail}` as NotificationNature) : null;
}

function subjectOf(item: Record<string, unknown>): AdminNotification["subject"] | null {
  if (item.kind === "music_traffic" && String(item.detail).startsWith("site_")) return { memorialId: null };
  if (item.kind !== "alert") return typeof item.memorialId === "string" ? { memorialId: item.memorialId } : null;
  const service = SERVICE_IDS.find((id) => id === item.service);
  return service && typeof item.explanation === "string" ? { service, explanation: item.explanation } : null;
}

/** Anything unexpected is refused as a whole: never an empty list nor a wrong count. */
export function parseNotificationPage(data: unknown): NotificationPage {
  const page = data as Record<string, unknown> | null;
  if (!page || !Array.isArray(page.items) || !Number.isInteger(page.unread) || (page.unread as number) < 0
    || typeof page.hasMore !== "boolean" || !isTimestamp(page.startedAt) || !isTimestamp(page.readAt)) {
    throw new Error("Unexpected notification page");
  }
  const items = page.items.map((item: Record<string, unknown> | null) => {
    const nature = natureOf(item?.kind, item?.detail);
    const subject = item && subjectOf(item);
    if (!item || !nature || !subject || !isNotificationId(item.id) || !isTimestamp(item.at) || typeof item.read !== "boolean") {
      throw new Error("Unexpected notification");
    }
    return { id: item.id, nature, subject, at: item.at, read: item.read };
  });
  return { items, unread: page.unread as number, hasMore: page.hasMore, startedAt: page.startedAt, readAt: page.readAt };
}

export interface NotificationCriteria { unreadOnly: boolean; before: NotificationCursor | null }

type RawParams = Record<string, string | string[] | undefined>;

/** `null`: an address this page never produced. Refused rather than read as the first page. */
export function parseNotificationCriteria({ filtre, avant, ref }: RawParams): NotificationCriteria | null {
  if (filtre !== undefined && filtre !== "non-lues") return null;
  const unreadOnly = filtre === "non-lues";
  if (avant === undefined && ref === undefined) return { unreadOnly, before: null };
  return isTimestamp(avant) && isNotificationId(ref) ? { unreadOnly, before: { at: avant, id: ref } } : null;
}

export function notificationsHref({ unreadOnly, before }: NotificationCriteria): string {
  const params = new URLSearchParams();
  if (unreadOnly) params.set("filtre", "non-lues");
  if (before) {
    params.set("avant", before.at);
    params.set("ref", before.id);
  }
  const query = params.toString();
  return `/admin/notifications${query ? `?${query}` : ""}`;
}
