import { encode } from "uqr";
import { publicTributeUrl } from "@/lib/memorial/public/public-tribute-url";

/**
 * 09-Q — the QR code of a tribute: its permanent public address, nothing
 * else (no token, no tracking, no third party). Black on white, highest error
 * correction, the four white modules the standard asks for.
 *
 * Nothing is stored: the same address always gives the same drawing. Another
 * version of `uqr` could draw another symbol for the same address, so its
 * version is pinned and tribute-qr.test.ts holds the reference drawing.
 */
const QUIET_ZONE = 4;

export interface TributeQr {
  /** Modules per side, white border included. */
  size: number;
  /** The dark modules as ONE path, in module units. */
  path: string;
}

export function tributeQr(publicSlug: string): TributeQr {
  const { data, size } = encode(publicTributeUrl(publicSlug), { ecc: "H", border: QUIET_ZONE });
  let path = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!data[y][x]) continue;
      let end = x;
      while (end < size && data[y][end]) end++;
      path += `M${x} ${y}h${end - x}v1h-${end - x}z`;
      x = end;
    }
  }
  return { size, path };
}

/** The professional file: 40 mm, one black outline, sharp at any size. */
export function tributeQrSvg(publicSlug: string): string {
  const { size, path } = tributeQr(publicSlug);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="40mm" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">` +
    `<path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#000" d="${path}"/></svg>\n`
  );
}
