"use client";

import { useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { AlbumDownloadsPausedContext } from "./album-lots";
import styles from "./DynamicPolaroid.module.css";

/**
 * Optimisation photographique V1 — la photo d'un tirage, montrée
 * seulement ENTIÈRE : jamais une image à moitié dessinée pendant son
 * chargement, jamais l'icône d'image cassée en cas d'échec (URL signée
 * expirée, réseau). Tant qu'elle n'est pas entièrement chargée, le
 * papier du tirage reste seul (état discret) ; puis elle apparaît par un
 * court fondu (aucun sous `prefers-reduced-motion`). Une photo déjà
 * chargée au montage (cache) est montrée d'emblée, sans fondu.
 *
 * La boîte de l'image (`box(layout.photo)`) et ses attributs sont ceux du
 * tirage : aucune géométrie ne change, seule la visibilité attend.
 *
 * 10-B3-B :
 *  - `src` vide : la photographie appartient à un lot de l'Album pas
 *    encore signé ; aucune image n'est rendue, le papier reste seul —
 *    exactement l'état de chargement existant ;
 *  - `variant` : la variante d'album (960 px) n'est choisie que si sa
 *    définition NATIVE couvre la boîte réellement affichée multipliée par
 *    la densité de l'écran (`devicePixelRatio`). Sinon l'image principale.
 *    Jamais d'image agrandie au-delà de sa définition, jamais de retour
 *    en arrière vers une image plus petite.
 */
type PhotoState = "loading" | "ready" | "revealed" | "error";

export interface PolaroidPhotoVariant {
  src: string;
  /** Natural width of the variant (px). */
  width: number;
}

interface PolaroidPhotoProps {
  src: string;
  alt: string;
  style: CSSProperties;
  loading?: "eager" | "lazy";
  variant?: PolaroidPhotoVariant | null;
}

/** The image to load for a box of `cssWidth` CSS px at `dpr`: the variant only when it suffices. */
export function choosePhotoSource(input: { src: string; variant: PolaroidPhotoVariant | null | undefined; cssWidth: number; dpr: number }): string {
  const { src, variant, cssWidth, dpr } = input;
  if (!variant || !(cssWidth > 0) || !(dpr > 0)) return src;
  const needed = Math.ceil(cssWidth * dpr);
  return variant.width >= needed ? variant.src : src;
}

export function PolaroidPhoto({ src, alt, style, loading, variant }: PolaroidPhotoProps) {
  const ref = useRef<HTMLImageElement>(null);
  const [state, setState] = useState<PhotoState>("loading");
  // Without a variant the image is the main one from the first render (unchanged behaviour).
  const [chosen, setChosen] = useState<string | null>(variant ? null : src);

  // 10-B3-B — choose before the first paint, from the real displayed size.
  useLayoutEffect(() => {
    if (!variant) return;
    const img = ref.current;
    if (img === null) return;
    const pick = () => {
      const next = choosePhotoSource({ src, variant, cssWidth: img.getBoundingClientRect().width, dpr: window.devicePixelRatio || 1 });
      // Never downgrade: once the main image is chosen, it stays.
      setChosen((current) => (current === src ? current : next));
    };
    pick();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(pick);
    ro.observe(img);
    return () => ro.disconnect();
  }, [src, variant]);

  // 10-B3-B — an Album photograph (lazy) still downloading is PARKED (its
  // source removed, which cancels the transfer) once the visitor is far
  // past it, and resumes when it comes back near: a visitor scrolling a
  // 500-photograph Album never queues hundreds of downloads ahead of the
  // memory they open. A photograph already shown is never touched.
  const [parked, setParked] = useState(false);
  useEffect(() => {
    if (loading !== "lazy" || typeof IntersectionObserver === "undefined") return;
    const img = ref.current;
    if (img === null) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        const shown = img.complete && img.naturalWidth > 0 && img.getAttribute("src") !== null;
        setParked(!entry.isIntersecting && !shown);
      },
      { rootMargin: "150% 0px 150% 0px" },
    );
    io.observe(img);
    return () => io.disconnect();
  }, [loading]);
  // While the Viewer is open over the Album, its unfinished downloads wait.
  const paused = useContext(AlbumDownloadsPausedContext) && loading === "lazy";
  const [shown, setShown] = useState(false);
  const away = parked || (paused && !shown);
  // Back near the viewport: a parked photograph loads again from scratch.
  useEffect(() => {
    if (!away) setState((current) => (current === "error" && ref.current?.complete === false ? "loading" : current));
  }, [away]);

  // Déjà là au montage (cache) : montrée d'emblée.
  useLayoutEffect(() => {
    const img = ref.current;
    if (img?.complete && img.naturalWidth > 0 && chosen !== null) setState("ready");
  }, [chosen]);

  // Fully downloaded: revealed. No forced `decode()` — the browser keeps
  // decoding the photo at its displayed scale, exactly as before (an
  // explicit full-size decode changes resampled pixels, ≤ 5/255).
  function onLoad() {
    setShown(true);
    setState((current) => (current === "loading" ? "revealed" : current));
  }

  if (src === "") return null;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      {...(chosen !== null && !away ? { src: chosen } : {})}
      alt={alt}
      className={styles.photo}
      style={style}
      draggable={false}
      data-photo-state={state}
      {...(variant ? { "data-photo-source": chosen === null ? "pending" : chosen === src ? "main" : "variant" } : {})}
      onLoad={onLoad}
      onError={() => {
        // A parked photograph (source removed on purpose) is not broken.
        if (ref.current?.getAttribute("src") === null) return;
        setState("error");
      }}
      {...(loading ? { loading, decoding: "async" as const } : {})}
    />
  );
}
