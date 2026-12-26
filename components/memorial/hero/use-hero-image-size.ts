import { useCallback, useState, type CSSProperties, type SyntheticEvent } from "react";
import type { HeroCrop } from "@/types/hero";
import type { HeroCropImageSize } from "@/lib/memorial/hero-crop-geometry";

const UNRESOLVED_IMAGE_SIZE: HeroCropImageSize = { naturalWidth: 0, naturalHeight: 0 };

/**
 * 13-B.01 — the photo's real dimensions, shared by the two Heroes.
 *
 * On a server-rendered page the photo often finishes loading BEFORE React
 * attaches `onLoad`: the event is lost, the dimensions stayed 0 × 0 and the
 * crop geometry's square fallback stretched the photo for good. The ref
 * reads an image that is already decoded; `onLoad` covers every other case.
 */
export function useHeroImageSize() {
  const [imageSize, setImageSize] = useState<HeroCropImageSize>(UNRESOLVED_IMAGE_SIZE);
  const measure = useCallback((img: HTMLImageElement) => {
    const { naturalWidth, naturalHeight } = img;
    setImageSize((previous) =>
      previous.naturalWidth === naturalWidth && previous.naturalHeight === naturalHeight
        ? previous
        : { naturalWidth, naturalHeight },
    );
  }, []);
  const ref = useCallback(
    (img: HTMLImageElement | null) => {
      if (img !== null && img.complete && img.naturalWidth > 0) measure(img);
    },
    [measure],
  );
  const onLoad = useCallback((event: SyntheticEvent<HTMLImageElement>) => measure(event.currentTarget), [measure]);
  return { imageSize, photoImageProps: { ref, onLoad } };
}

/**
 * Before the page is active (no JavaScript yet) the dimensions are unknown:
 * the photo then covers its box around the family's focal point instead of
 * being stretched to it. Nothing is added once the real geometry applies.
 */
export function unresolvedPhotoStyle(imageSize: HeroCropImageSize, crop: HeroCrop): CSSProperties {
  return imageSize.naturalWidth > 0
    ? {}
    : { objectFit: "cover", objectPosition: `${crop.focalX * 100}% ${crop.focalY * 100}%` };
}
