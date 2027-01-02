import type { CSSProperties } from "react";
import type { BandPaperFormat } from "@/config/epure-paper";
import type { GalleryComposition } from "@/config/gallery-compositions";
import { decorLayers } from "@/lib/memorial/decor/decor-layers";
import styles from "./GalleryCultural.module.css";

/**
 * 13-B.08 — the decor of a cultural Gallery or Album: the Master's top, its
 * authentic foot and, when the content is taller, the seamless band between
 * them. It fills its positioned parent. Decoration only.
 */
export function GalleryGround({ composition, format, extended }: { composition: GalleryComposition; format: "mobile" | "desktop"; extended: boolean }) {
  const paper = composition.paper[format];
  return (
    <div className={styles.ground} style={groundVars(paper, composition.ground)} data-gallery-ground={composition.id} data-extended={extended} aria-hidden="true">
      <div className={styles.master} />
      {extended ? (
        <>
          <div className={styles.foot} />
          <div className={styles.band} />
        </>
      ) : null}
    </div>
  );
}

const imageSet = ({ avif, webp }: { avif: string; webp: string }) => `image-set(url(${avif}) type("image/avif"), url(${webp}) type("image/webp"))`;

function groundVars(paper: BandPaperFormat, ground: string): CSSProperties {
  return {
    "--ground": ground,
    ...decorLayers({ "--master": imageSet(paper.master), "--band": imageSet(paper.band) }),
    "--u": `calc(100cqw / ${paper.canvas.width})`,
    "--ch": paper.canvas.height,
    "--cut": paper.cutY,
    "--fade": paper.fadePx,
  } as CSSProperties;
}
