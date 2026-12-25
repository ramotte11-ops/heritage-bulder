// One locale and one zone on purpose: French legal time, summer and winter,
// whatever the server's or the reader's machine says.
const format = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat("fr-FR", { ...options, timeZone: "Europe/Paris" });
  return (iso: string) => formatter.format(new Date(iso));
};

const full = format({ dateStyle: "long", timeStyle: "short" });

export const formatDate = (iso: string) => `${full(iso)}, heure de Paris`;

/** Day and time, where the page or the column says whose time it is. */
export const formatMoment = format({ dateStyle: "medium", timeStyle: "short" });

/** The day alone, where several dates share one row. */
export const formatDay = format({ dateStyle: "medium" });
