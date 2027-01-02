"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useRouter } from "next/navigation";
import type { A13FamilyMedia } from "@/lib/memorial/gallery/gallery-desktop-runtime";
import { signedUrlEndsSoon } from "@/lib/memorial/assembly/loaded-photos";
import { ALBUM_LOT_REFRESH_AFTER_MS, ALBUM_LOT_SIZE, type AlbumLotLoader } from "@/lib/memorial/gallery/album-lot-types";

/**
 * 10-B3-B — the Album's photographs, signed lot by lot as the visitor
 * approaches them (never the 500 at once).
 *
 * The host page provides the loader: the public page a Server Action
 * bound to its slug and published version, the private preview one bound
 * to the memorial (owner proven on every call). No provider ⇒ no loader:
 * the media are used exactly as received (legacy behaviour).
 *
 * A lot is the 60 consecutive photographs (family order) containing the
 * one needed; the server re-checks every right on every lot and signs it
 * as one group. A `stale` answer (republication) refreshes the page so
 * two published copies are never mixed; `closed` leaves the paper alone.
 */
interface AlbumLotSource {
  load: AlbumLotLoader;
  /** The public copy changed under the visitor: reload the page's data (never mix two copies). */
  onStale: () => void;
}

const AlbumLotContext = createContext<AlbumLotSource | null>(null);

/** Rendered only inside the app router (public page, Builder preview). */
export function AlbumLotProvider({ load, children }: { load: AlbumLotLoader; children: ReactNode }) {
  const router = useRouter();
  const value = useMemo<AlbumLotSource>(() => ({ load, onStale: () => router.refresh() }), [load, router]);
  return <AlbumLotContext.Provider value={value}>{children}</AlbumLotContext.Provider>;
}

/**
 * 10-B3-B — true while the Viewer is open over the Album: the Album's
 * photographs still downloading are paused, so the memory the visitor
 * opened gets the whole connection. They resume when the Viewer closes.
 */
export const AlbumDownloadsPausedContext = createContext(false);

interface Signed {
  src: string;
  variantSrc: string | null;
  at: number;
}

export interface AlbumLots {
  /** The media with every signed URL received so far. */
  media: A13FamilyMedia[];
  /** Makes sure the lots containing these indices are signed (and fresh); resolves with the latest media. */
  ensure: (indices: readonly number[]) => Promise<A13FamilyMedia[]>;
  /** Whether lots are loaded on demand here. */
  lazy: boolean;
}

export function useAlbumLots(input: readonly A13FamilyMedia[]): AlbumLots {
  const source = useContext(AlbumLotContext);
  const load = source?.load ?? null;
  const onStale = source?.onStale;
  const [signed, setSigned] = useState<ReadonlyMap<string, Signed>>(() => new Map());
  const signedRef = useRef(signed);
  const inFlight = useRef(new Map<number, Promise<void>>());
  const refreshed = useRef(false);
  // Initial URLs (first lot, signed with the page) carry the page's age.
  const born = useRef(0);
  useEffect(() => {
    born.current = Date.now();
  }, []);

  const media = useMemo(
    () =>
      input.map((m) => {
        const s = signed.get(m.mediaId);
        return s === undefined ? m : { ...m, src: s.src, variantSrc: s.variantSrc };
      }),
    [input, signed],
  );
  const mediaRef = useRef(media);
  useEffect(() => {
    mediaRef.current = media;
    signedRef.current = signed;
  }, [media, signed]);

  const fetchLot = useCallback(
    (lot: number): Promise<void> => {
      if (load === null) return Promise.resolve();
      const existing = inFlight.current.get(lot);
      if (existing) return existing;
      const ids = input.slice(lot * ALBUM_LOT_SIZE, (lot + 1) * ALBUM_LOT_SIZE).map((m) => m.mediaId);
      const run = (async () => {
        try {
          const result = await load(ids);
          if (result.status === "ok") {
            const at = Date.now();
            setSigned((current) => {
              const next = new Map(current);
              for (const item of result.items) next.set(item.mediaId, { src: item.src, variantSrc: item.variantSrc, at });
              signedRef.current = next;
              return next;
            });
          } else if (result.status === "stale" && !refreshed.current) {
            refreshed.current = true;
            onStale?.();
          }
        } catch {
          // A failed lot leaves its prints on paper; a later approach retries.
        } finally {
          inFlight.current.delete(lot);
        }
      })();
      inFlight.current.set(lot, run);
      return run;
    },
    [load, input, onStale],
  );

  const ensure = useCallback(
    async (indices: readonly number[]) => {
      if (load === null) return mediaRef.current;
      const now = Date.now();
      const lots = new Set<number>();
      for (const index of indices) {
        const m = input[index];
        if (m === undefined) continue;
        const s = signedRef.current.get(m.mediaId);
        const age = s !== undefined ? now - s.at : m.src !== "" ? now - born.current : Infinity;
        // COR-01 — a print kept from an earlier opening is older than the page.
        const kept = s === undefined && m.variantSrc ? signedUrlEndsSoon(m.variantSrc) : false;
        if (kept || age > ALBUM_LOT_REFRESH_AFTER_MS) lots.add(Math.floor(index / ALBUM_LOT_SIZE));
      }
      await Promise.all([...lots].map(fetchLot));
      // Let React commit the new URLs before the caller reads them.
      await new Promise((resolve) => setTimeout(resolve, 0));
      return mediaRef.current;
    },
    [load, input, fetchLot],
  );

  return { media, ensure, lazy: load !== null };
}

/**
 * 10-B3-B — watches the Album's prints and asks for their lot as they
 * come within about one screen of the viewport (no visible pagination).
 * Only prints whose photograph is not signed (or whose URL went stale and
 * is not displayed yet) trigger a request.
 */
export function useAlbumLotApproach(
  rootRef: RefObject<HTMLElement | null>,
  active: boolean,
  lots: AlbumLots,
): void {
  const { ensure, lazy } = lots;
  useEffect(() => {
    const root = rootRef.current;
    if (!active || !lazy || root === null || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const wanted: number[] = [];
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const host = entry.target as HTMLElement;
          const index = Number(host.dataset.mediaIndex);
          if (!Number.isInteger(index)) continue;
          const img = host.querySelector("img[data-photo-state]") as HTMLImageElement | null;
          const shown = img !== null && img.complete && img.naturalWidth > 0;
          if (!shown) wanted.push(index);
        }
        if (wanted.length > 0) void ensure(wanted);
      },
      { rootMargin: "100% 0px 100% 0px" },
    );
    const observe = () => root.querySelectorAll<HTMLElement>("[data-media-index]").forEach((el) => observer.observe(el));
    observe();
    const mo = new MutationObserver(observe);
    mo.observe(root, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      observer.disconnect();
    };
  }, [rootRef, active, lazy, ensure]);
}
