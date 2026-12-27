"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { usePlacements } from "@/components/memorial/placements";
import type { AlbumMedia } from "@/lib/memorial/album/album-layout";
import { bindFamilyAlbum, familyAlbumKey, solveFamilyAlbum, type FamilyAlbumFormat, type FamilyAlbums } from "@/lib/memorial/album/family-album";

/** Ce que l'Album lit de chaque photographie, stable tant que rien de cela ne change (un lien signé n'en fait pas partie). */
export function useAlbumMedia(media: readonly AlbumMedia[]): AlbumMedia[] {
  const print = JSON.stringify(media.map((m) => [m.mediaId, m.width, m.height, m.caption]));
  return useMemo(() => (JSON.parse(print) as [string, number, number, string | null][]).map(([mediaId, width, height, caption]) => ({ mediaId, width, height, caption })), [print]);
}

/**
 * 13-B.14 — la géométrie de l'Album de la famille, calculée une fois par suite
 * de dimensions, hors du fil de la page ; `null` : elle arrive. Un navigateur
 * sans Worker, ou un Worker en échec, la calcule ici : l'Album n'est jamais
 * perdu. `wanted` faux : rien n'est demandé.
 */
export function useFamilyAlbum<F extends FamilyAlbumFormat>(format: F, media: readonly AlbumMedia[], wanted = true): FamilyAlbums[F] | null {
  const engine = usePlacements();
  const key = familyAlbumKey(format, media);
  const known = useSyncExternalStore(engine.subscribe, () => engine.getAlbum(key, format), () => undefined);
  const here = wanted && (typeof Worker !== "function" || known === "failed");
  useEffect(() => {
    if (!wanted || here) return;
    engine.requestAlbum(key, format, media);
    return () => engine.release(key);
    // `key` porte toutes les dimensions lues dans `media`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, wanted, here, key, format]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const local = useMemo(() => (here ? solveFamilyAlbum(format, media) : null), [here, key, format]);
  const album = !wanted ? null : local ?? (known === "failed" ? undefined : known);
  return useMemo(() => (album ? bindFamilyAlbum(album, media.map((m) => m.mediaId)) : null), [album, media]);
}
