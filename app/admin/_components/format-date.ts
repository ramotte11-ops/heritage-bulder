// Fixed locale and UTC on purpose: two staff members reading the same
// ticket must see the same timestamp, whatever their machine says.
const DATE_FORMAT = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "UTC",
});

export function formatDate(iso: string): string {
  return `${DATE_FORMAT.format(new Date(iso))} UTC`;
}

const DAY_FORMAT = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "UTC" });

/** The day alone, where several dates share one row. */
export function formatDay(value: string): string {
  return DAY_FORMAT.format(new Date(value));
}

const PARIS_FORMAT = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Paris" });

/** French legal time, summer and winter, whatever the server's or the reader's zone. */
export function formatParisDate(iso: string): string {
  return `${PARIS_FORMAT.format(new Date(iso))}, heure de Paris`;
}
