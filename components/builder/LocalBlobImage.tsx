"use client";

import { useEffect, useRef, type ImgHTMLAttributes } from "react";
import { ARRIVING, useImageArrival } from "@/components/feedback/ArrivingImage";

export interface LocalBlobImageProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> {
  alt: string;
  blob: Blob;
}

/** Client-only object URL ownership shared by guest Hero and future local media screens. */
export function LocalBlobImage({ alt, blob, className = "", ...props }: LocalBlobImageProps) {
  const imageRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    const displayUrl = URL.createObjectURL(blob);
    const image = imageRef.current;
    if (image !== null) image.src = displayUrl;
    return () => URL.revokeObjectURL(displayUrl);
  }, [blob]);
  // After the effect above: the picture's address is then installed.
  useImageArrival(imageRef, blob);

  // The empty mount value is identical during SSR and hydration. The effect
  // installs the client-only blob URL immediately afterward.
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={imageRef} alt={alt} {...props} {...ARRIVING} className={`${ARRIVING.className} ${className}`} />;
}
