import type { AssembledMemorial } from "./assemble-memorial";

/**
 * COR-01 — the photographs this page has already downloaded.
 *
 * Each opening of the Preview (and each comparison of collections) is
 * authorised and assembled again by the server, which signs every private
 * photo anew: a new address, so the browser downloaded the same photograph
 * again while the decors came straight from its cache — the decor without
 * its photo. When the SAME stored file is already in the page under an
 * address that is still valid, that address is kept.
 *
 * Nothing is prolonged: no cache header, no lifetime changes, an address is
 * never used in its last minute, and a photo replaced, removed or refused by
 * the server is not in the new assembly — so never shown. The ledger lives in
 * the page's memory only.
 */
const LAST_MINUTE_MS = 60_000;

/** Time left on a Storage signed address, read from its own token; `null` when it says nothing. */
export function signedUrlRemainingMs(url: string, now: number = Date.now()): number | null {
  try {
    const payload = new URL(url).searchParams.get("token")?.split(".")[1];
    if (payload === undefined) return null;
    const { exp } = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as { exp?: unknown };
    return typeof exp === "number" ? exp * 1000 - now : null;
  } catch {
    return null;
  }
}

/** True in the last minute of a signed address (and after it). */
export function signedUrlEndsSoon(url: string): boolean {
  const remaining = signedUrlRemainingMs(url);
  return remaining !== null && remaining < LAST_MINUTE_MS;
}

/** The stored file an address designates, whatever its signature. */
const storedFile = (url: string) => url.split("?", 1)[0];

export class LoadedPhotos {
  private readonly addresses = new Map<string, string>();

  /** An image of the page finished loading: only signed addresses are noted. */
  note(url: string): void {
    if (signedUrlRemainingMs(url) !== null) this.addresses.set(storedFile(url), url);
  }

  /** The address already loaded for the same stored file, or the new one. */
  private keep(url: string): string {
    const loaded = this.addresses.get(storedFile(url));
    if (loaded === undefined) return url;
    const remaining = signedUrlRemainingMs(loaded);
    return remaining !== null && remaining >= LAST_MINUTE_MS ? loaded : url;
  }

  /** The same assembly, its photographs under the addresses already in the page.
   * Gallery originals (`src`) keep the new address: the Viewer may open much later. */
  reuse(assembled: AssembledMemorial): AssembledMemorial {
    if (this.addresses.size === 0) return assembled;
    const withLoaded = (section: AssembledMemorial["sections"][number]): typeof section => {
      switch (section.rendererKey) {
        case "HeroIntemporel": {
          const { photo } = section.props;
          return photo ? { ...section, props: { ...section.props, photo: { ...photo, readUrl: this.keep(photo.readUrl) } } } : section;
        }
        case "HeroEpure": {
          const { photo } = section.props;
          return photo ? { ...section, props: { ...section.props, photo: { ...photo, readUrl: this.keep(photo.readUrl) } } } : section;
        }
        case "GalleryIntemporel":
          return {
            ...section,
            props: { ...section.props, media: section.props.media.map((item) => (item.variantSrc ? { ...item, variantSrc: this.keep(item.variantSrc) } : item)) },
          };
        default:
          return section;
      }
    };
    return { ...assembled, sections: assembled.sections.map(withLoaded), archivedSections: assembled.archivedSections.map(withLoaded) };
  }
}
