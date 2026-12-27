import { layoutAlbum, type AlbumLayout } from "./album-layout";
import { solveAlbumMobileGeometry, type AlbumMobileGeometry } from "./album-mobile-layout";

/**
 * 13-B.14 — la géométrie de l'Album de la famille, à partir des seules
 * dimensions : ni identifiant, ni lien, ni légende. Elle se calcule hors du fil
 * de la page et sert tant que ces dimensions ne changent pas ; des liens signés
 * plus tard, ou renouvelés, n'y touchent pas.
 */
export interface FamilyAlbums {
  desktop: AlbumLayout;
  mobile: AlbumMobileGeometry;
}
export type FamilyAlbumFormat = keyof FamilyAlbums;
export interface PhotoShape {
  width: number;
  height: number;
}

export const familyAlbumKey = (format: FamilyAlbumFormat, shapes: readonly PhotoShape[]) => `album|${format}|${shapes.map((s) => `${s.width}x${s.height}`).join(",")}`;

/** `mediaId` : le rang de la photographie. */
export function solveFamilyAlbum<F extends FamilyAlbumFormat>(format: F, shapes: readonly PhotoShape[]): FamilyAlbums[F];
export function solveFamilyAlbum(format: FamilyAlbumFormat, shapes: readonly PhotoShape[]): AlbumLayout | AlbumMobileGeometry {
  const media = shapes.map(({ width, height }, i) => ({ mediaId: `${i}`, width, height, caption: null }));
  return format === "desktop" ? layoutAlbum(media, null) : solveAlbumMobileGeometry(media);
}

/** La même géométrie, chaque tirage rendu à sa photographie. */
export function bindFamilyAlbum<A extends AlbumLayout | AlbumMobileGeometry>(album: A, ids: readonly string[]): A {
  return { ...album, prints: album.prints.map((print) => ({ ...print, mediaId: ids[print.mediaIndex] })) };
}
