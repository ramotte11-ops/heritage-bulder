/** 09-Q — the two pages of a published tribute, in the family space. */
export function sharePath(memorialId: string): string {
  return `/owner/hommages/${encodeURIComponent(memorialId)}/partager`;
}

/** « Son souvenir continue de vivre. » — where a first publication leads. */
export function publishedPath(memorialId: string): string {
  return `/owner/hommages/${encodeURIComponent(memorialId)}/publie`;
}

export const NOTIFICATIONS_PATH = "/owner/notifications";

/** The same pages, from the authorized Builder route; `null` for any other path. */
export function memorialIdOfBuilderPath(builderPath: string | null): string | null {
  const match = /^\/builder\/([^/?#]+)$/.exec(builderPath ?? "");
  return match === null ? null : decodeURIComponent(match[1]);
}

export type QrFormat = "png" | "svg";

export function qrPath(memorialId: string, format: QrFormat): string {
  return `/owner/hommages/${encodeURIComponent(memorialId)}/qr?format=${format}`;
}

/** No name in it: the file travels to printers and engravers. */
export function qrFileName(publicSlug: string, format: QrFormat): string {
  return `heritage-qr-code-${publicSlug.slice(0, 12)}.${format}`;
}
