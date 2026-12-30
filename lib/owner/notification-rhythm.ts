/** 09-Q — how often a family hears about new attentions (one mail for all its tributes). */
export const NOTIFICATION_RHYTHMS = ["daily", "weekly", "none"] as const;
export type NotificationRhythm = (typeof NOTIFICATION_RHYTHMS)[number];

export function isNotificationRhythm(value: unknown): value is NotificationRhythm {
  return NOTIFICATION_RHYTHMS.includes(value as NotificationRhythm);
}
