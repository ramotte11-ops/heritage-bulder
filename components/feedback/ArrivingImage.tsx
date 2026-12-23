"use client";

import { useEffect, useRef, type ImgHTMLAttributes, type RefObject } from "react";
import styles from "./waiting.module.css";

/** The skeleton an `<img>` wears until its picture is there. */
export const ARRIVING = { className: styles.media, "data-media": "waiting" } as const;

/**
 * UX-D2 — follows one `<img>`: « waiting » until its picture is painted (or
 * known not to come: its `alt` is then shown). `source` identifies the
 * picture, so that a replacement waits again. Written on the element, like
 * the browser's own loading state: no render for each photograph.
 */
export function useImageArrival(imageRef: RefObject<HTMLImageElement | null>, source: unknown): void {
  useEffect(() => {
    const image = imageRef.current;
    if (image === null) return;
    const settle = () => image.setAttribute("data-media", "settled");
    if (image.complete && image.hasAttribute("src")) {
      settle();
      return;
    }
    image.setAttribute("data-media", "waiting");
    image.addEventListener("load", settle);
    image.addEventListener("error", settle);
    return () => {
      image.removeEventListener("load", settle);
      image.removeEventListener("error", settle);
    };
  }, [imageRef, source]);
}

/** An `<img>` for a signed or `blob:` URL, never optimized nor persisted. */
export function ArrivingImage({
  src,
  alt,
  className = "",
  ...props
}: Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & { src: string; alt: string }) {
  const imageRef = useRef<HTMLImageElement | null>(null);
  useImageArrival(imageRef, src);
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img ref={imageRef} src={src} alt={alt} {...props} {...ARRIVING} className={`${ARRIVING.className} ${className}`} />
  );
}
