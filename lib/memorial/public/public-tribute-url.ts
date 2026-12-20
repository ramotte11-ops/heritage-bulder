/** Permanent family sharing address, independent of the current deployment. */
export function publicTributeUrl(publicSlug: string): string {
  return `https://herelys.com/hommage/${encodeURIComponent(publicSlug)}`;
}
