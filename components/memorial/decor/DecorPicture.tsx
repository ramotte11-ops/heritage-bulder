import type { ComponentPropsWithoutRef } from "react";
import { NO_DOWNLOAD_PIXEL } from "@/lib/memorial/decor/no-download-pixel";
import { decorDerivative } from "@/lib/memorial/decor/decor-layers";

/**
 * COR-01 — a Studio decor drawn by an `<img>`: its AVIF derivative where the
 * browser reads it, the Master itself otherwise. Same box, same pixels' place:
 * the wrapper has no box of its own.
 *
 * The Master is a last `<source>`, never the `src`: when the picture is
 * unmounted (another collection, an album closed), Firefox falls back to the
 * `src` and would download the whole Master for nothing.
 *
 * `src` is written last: a `loading="lazy"` decor must be lazy BEFORE it has
 * an address, or Firefox and Safari start the download at once.
 */
export function DecorPicture({ src, alt = "", ...image }: Omit<ComponentPropsWithoutRef<"img">, "src"> & { src: string }) {
  const avif = decorDerivative(src);
  // eslint-disable-next-line @next/next/no-img-element
  if (avif === undefined) return <img alt={alt} {...image} src={src} />;
  return (
    <picture style={{ display: "contents" }}>
      <source type="image/avif" srcSet={avif} />
      <source srcSet={src} />
      <img alt={alt} {...image} src={NO_DOWNLOAD_PIXEL} />
    </picture>
  );
}
