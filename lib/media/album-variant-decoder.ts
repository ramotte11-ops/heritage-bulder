import sharp from "sharp";
import type { DecodedVariant } from "./album-variant";

/**
 * 10-B3-B — décodage RÉEL d'une variante d'album côté serveur (sharp) :
 * l'image est décodée entièrement (pixels bruts), pas seulement son
 * en-tête. Les métadonnées personnelles (EXIF, XMP, IPTC) sont signalées ;
 * le profil couleur ICC est mesuré (admis, borné : voir album-variant.ts).
 * SERVER ONLY (dépendance native).
 */
export async function decodeAlbumVariant(bytes: Uint8Array): Promise<DecodedVariant> {
  const image = sharp(bytes, { failOn: "error", limitInputPixels: 960 * 960, pages: 1 });
  const meta = await image.metadata();
  const { info } = await image.raw().toBuffer({ resolveWithObject: true });
  return {
    format: meta.format ?? "",
    width: info.width,
    height: info.height,
    hasMetadata: meta.exif !== undefined || meta.xmp !== undefined || meta.iptc !== undefined,
    iccBytes: meta.icc?.byteLength ?? 0,
  };
}
