import { useCallback, useEffect, useRef, useState, type CSSProperties, type SyntheticEvent } from "react";
import type { HeroCrop } from "@/types/hero";
import type { HeroCropImageSize } from "@/lib/memorial/hero-crop-geometry";

const UNRESOLVED_IMAGE_SIZE: HeroCropImageSize = { naturalWidth: 0, naturalHeight: 0 };

/** COR-01 — a photo that fails once is asked for again after this pause. */
export const HERO_PHOTO_RETRY_MS = 1500;

/** The same file, asked for anew: Safari keeps the failure of an address it was
 * told to preload, and would not send the request again. Local addresses (a
 * photo being prepared in the Builder) take no parameter. */
const secondAddress = (src: string) => (/^https?:/.test(src) ? `${src}${src.includes("?") ? "&" : "?"}retry=1` : src);

/**
 * 13-B.01 — the photo's real dimensions, shared by the two Heroes.
 *
 * On a server-rendered page the photo often finishes loading BEFORE React
 * attaches `onLoad`: the event is lost, the dimensions stayed 0 × 0 and the
 * crop geometry's square fallback stretched the photo for good. The ref
 * reads an image that is already decoded; `onLoad` covers every other case.
 *
 * COR-01 — it is also the one image the page is opened for: requested before
 * any decor (`fetchPriority`), asked for a second time after a network
 * hiccup, and reported as `photoFailed` only when both attempts failed.
 */
export function useHeroImageSize() {
  const [imageSize, setImageSize] = useState<HeroCropImageSize>(UNRESOLVED_IMAGE_SIZE);
  const [photoFailed, setPhotoFailed] = useState(false);
  // Per image, the address that failed and whether it was the last attempt: each photo gets its own second chance.
  const attempts = useRef(new WeakMap<HTMLImageElement, { src: string; last: boolean }>());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  const measure = useCallback((img: HTMLImageElement) => {
    const { naturalWidth, naturalHeight } = img;
    setPhotoFailed(false);
    setImageSize((previous) =>
      previous.naturalWidth === naturalWidth && previous.naturalHeight === naturalHeight
        ? previous
        : { naturalWidth, naturalHeight },
    );
  }, []);
  const fail = useCallback((img: HTMLImageElement) => {
    const { src } = img;
    const attempt = attempts.current.get(img);
    if (attempt?.src === src) {
      // While the second attempt is pending, the same failure may be reported twice (ref, then `error`).
      if (attempt.last) setPhotoFailed(true);
      return;
    }
    attempts.current.set(img, { src, last: false });
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      if (!img.isConnected || img.src !== src) return;
      const again = secondAddress(src);
      attempts.current.set(img, { src: again, last: true });
      img.src = again;
    }, HERO_PHOTO_RETRY_MS);
    timers.current.add(timer);
  }, []);
  const ref = useCallback(
    (img: HTMLImageElement | null) => {
      if (img === null || !img.complete) return;
      if (img.naturalWidth > 0) measure(img);
      // Complete with an address but no pixels: its `error` event was lost too.
      else if (img.currentSrc) fail(img);
    },
    [measure, fail],
  );
  const onLoad = useCallback((event: SyntheticEvent<HTMLImageElement>) => measure(event.currentTarget), [measure]);
  const onError = useCallback((event: SyntheticEvent<HTMLImageElement>) => fail(event.currentTarget), [fail]);
  return {
    imageSize,
    photoFailed,
    photoImageProps: { ref, onLoad, onError, fetchPriority: "high" as const, "data-hero-photo": photoFailed ? "unavailable" : undefined },
  };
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
