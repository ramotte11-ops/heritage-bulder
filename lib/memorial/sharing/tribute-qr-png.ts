import "server-only";
import sharp from "sharp";
import { tributeQrSvg } from "./tribute-qr";

export const QR_PNG_PIXELS = 2160;

/** 09-Q — 2 160 px at 300 dpi (18 cm). Whole pixels per module: no blurred edge. */
export async function tributeQrPng(publicSlug: string): Promise<Buffer> {
  const svg = tributeQrSvg(publicSlug).replace(/width="40mm" height="40mm"/, `width="${QR_PNG_PIXELS}" height="${QR_PNG_PIXELS}"`);
  return sharp(Buffer.from(svg)).greyscale().png({ compressionLevel: 9, palette: true, colours: 2, dither: 0 }).withMetadata({ density: 300 }).toBuffer();
}
