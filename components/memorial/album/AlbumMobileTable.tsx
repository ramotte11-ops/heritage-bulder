import type { CSSProperties, ReactNode } from "react";
import { A13_ALBUM_MOBILE_FRAME, A13_ALBUM_MOBILE_MATERIALS } from "@/config/album-a13-mobile-light";
import type { AlbumTheme } from "@/config/album-a13-dark-material";
import { A13_ALBUM_MOBILE_DARK_MATERIALS } from "@/config/album-a13-mobile-dark-material";
import type { Language } from "@/config/languages";
import { albumMobileMaterialPlan, type AlbumMobileLayout } from "@/lib/memorial/album/album-mobile-layout";
import { ALBUM_MOBILE_PER_CANVAS_PX, albumCulturalTitleBox, albumMobileTitle, albumTitleOffset } from "@/lib/memorial/album/album-title";
import { translate, translateWith } from "@/lib/i18n/translate";
import { ebGaramond, laBelleAurore } from "@/components/builder/fonts";
import { DynamicPolaroid } from "@/components/memorial/gallery/DynamicPolaroid";
import type { PolaroidPhotoVariant } from "@/components/memorial/gallery/PolaroidPhoto";
import styles from "./AlbumMobileTable.module.css";
import { GALLERY_EPURE_ALBUM } from "@/config/gallery-epure-v1";
import { a13CollectionAttr, useA13Collection, useGalleryComposition } from "@/components/memorial/gallery/a13-collection";
import { GalleryGround } from "@/components/memorial/gallery/cultural/GalleryGround";
import { galleryIdentityProps, GalleryTitle } from "@/components/memorial/gallery/cultural/GalleryTitle";
import { GALLERY_ALBUM_FOOT } from "@/config/gallery-compositions";
import { DecorPicture } from "@/components/memorial/decor/DecorPicture";

/**
 * A13 Full Album MOBILE LIGHT — the rendered table (Handoff V1.1).
 *
 * ONE canvas in the 1024 reference frame (`--k = 100cqw / 1024`, the
 * viewport scale s = W / 1024 — never a function of the media count), its
 * height the Album's own (`layout.height`): the page grows, memories never
 * shrink.
 *
 * - Materials (`layout.materials`): the photo-free TOP painted ONCE at the
 *   top, then the BODY stacked downward, each tile its native 1024 × 1536
 *   ratio (no stretch, no mirror), faded in by a linear alpha mask over
 *   112 (TOP→BODY) / 64 (BODY→BODY) source px; the material layer is
 *   clipped to the page (`overflow: hidden` on that layer only). The Master
 *   is never drawn.
 * - Prints: the shared `DynamicPolaroid` (same paper, window, caption
 *   renderer, activation), each with its caption band grown downward
 *   (`print.drawn`); DOM order = strict family order; depth = z-index only;
 *   groups are `display: contents` wrappers carrying diagnostics. First
 *   group eager, later groups `loading="lazy"`; every box comes from media
 *   metadata, so nothing moves when an image decodes.
 * - Every print is a real control (role button, Enter / Space, tap) that
 *   opens the shared Viewer (callback).
 * - Theme (Full Album Mobile Dark): MATERIAL ONLY, applied after the
 *   layout. Dark marks the root `data-a13-theme="dark"` (the key of the
 *   Dark rules of this sheet and of `DynamicPolaroid`), takes the Studio
 *   Dark TOP / BODY in the same material layers (same boxes, same
 *   crossfades) and gives every print the shared Dark material. Light
 *   (default) renders exactly as before.
 */

export interface AlbumMobileTableMedia {
  mediaId: string;
  src: string;
  alt: string;
  /** 10-B3-B — album variant, used only where its native definition suffices. */
  variant?: PolaroidPhotoVariant | null;
}

export interface AlbumMobileTableProps {
  layout: AlbumMobileLayout;
  media: readonly AlbumMobileTableMedia[];
  language: Language;
  onActivate?: (mediaId: string, mediaIndex: number) => void;
  eagerGroups?: number;
  qa?: boolean;
  /** Material theme (default Light). Never an input of the layout. */
  theme?: AlbumTheme;
  /**
   * Recette Builder V1 — the « Galerie de souvenirs » title on the Gallery's
   * Mobile title line; the prints are translated down only as far as the
   * title needs, the materials follow the taller page. Absent: as before.
   */
  withTitle?: boolean;
}

const k = (v: number) => `calc(${v} * var(--k))`;

/** The prints, translated down under the title (`withTitle`); otherwise no element at all. */
function Shift({ on, offset, height, children }: { on: boolean; offset: number; height: number; children: ReactNode }) {
  if (!on) return children;
  return (
    <div className={styles.shifted} style={{ top: k(offset), height: k(height) } as CSSProperties} data-album-shift="">
      {children}
    </div>
  );
}

export function AlbumMobileTable({ layout, media, language, onActivate, eagerGroups = 1, qa = false, theme = "light", withTitle = false }: AlbumMobileTableProps) {
  const dark = theme === "dark";
  // 13-L5 — Épure : matière seulement (tuiles TOP / BODY de même format, encres), mise en page Light inchangée.
  const epure = useA13Collection() === "epure" && !dark;
  const materials = dark ? A13_ALBUM_MOBILE_DARK_MATERIALS : epure ? GALLERY_EPURE_ALBUM.mobile : A13_ALBUM_MOBILE_MATERIALS;
  const n = layout.prints.length;
  const g = layout.geometry;
  // 13-B.08 — a cultural identity: its decor and title; the Album's own composition, only lower.
  const composition = useGalleryComposition();
  const title = withTitle ? albumMobileTitle(layout.stageWidth, dark ? "dark" : "light") : null;
  const offset = title ? albumTitleOffset(layout.prints.map((p) => p.drawnOuter), composition ? albumCulturalTitleBox(composition.collection, "mobile") : title.box) : 0;
  const master = composition ? composition.paper.mobile.canvas.height * ALBUM_MOBILE_PER_CANVAS_PX : 0;
  const height = composition ? Math.max(master, layout.height + offset + GALLERY_ALBUM_FOOT.mobile[composition.collection] * ALBUM_MOBILE_PER_CANVAS_PX) : layout.height + offset;
  const layers = offset > 0 ? albumMobileMaterialPlan(height) : layout.materials;
  return (
    <section
      className={`${styles.stage} ${laBelleAurore.variable}`}
      aria-label={translate(language, "album.label")}
      data-testid="album-memory-table"
      data-album-profile="mobile-light"
      data-album-count={g.count}
      data-album-groups={g.groups.length}
      data-album-status={layout.status}
      {...(dark ? { "data-a13-theme": "dark" } : {})}
      {...(epure ? a13CollectionAttr("epure") : {})}
      {...galleryIdentityProps(composition, "mobile")}
    >
      <div className={styles.canvas} style={{ height: k(height) } as CSSProperties} data-album-height={layout.height.toFixed(3)} data-album-mobile-canvas="" {...(title ? { "data-album-title-offset": offset.toFixed(3) } : {})}>
        {composition ? <GalleryGround composition={composition} format="mobile" extended={height > master + 0.5} /> : (
        <div className={styles.material} aria-hidden="true" data-testid="album-material">
          {layers.map((m, i) => {
            const asset = materials[m.asset];
            const mask = m.fadeIn > 0 ? `linear-gradient(to bottom, transparent 0, #000 ${k(m.fadeIn)})` : undefined;
            return (
              <DecorPicture
                key={i}
                className={styles.tile}
                src={asset.src}
                alt=""
                width={asset.width}
                height={asset.height}
                loading={i === 0 ? "eager" : "lazy"}
                decoding="async"
                draggable={false}
                style={{ top: k(m.y), height: k(m.height), ...(mask ? { maskImage: mask, WebkitMaskImage: mask } : {}) }}
                data-material={m.asset}
                data-material-y={m.y}
                data-material-fade={m.fadeIn}
              />
            );
          })}
        </div>
        )}
        {title && composition ? <GalleryTitle composition={composition} format="mobile" title={translate(language, "album.title")} subtitle={null} unit={`var(--k) * ${ALBUM_MOBILE_PER_CANVAS_PX}`} zIndex={1} /> : title ? (
          <h2 className={`${styles.title} ${ebGaramond.className}`} style={{ top: k(title.box.top), fontSize: k(title.fontSize), maxWidth: k(title.maxWidth) }}>
            {translate(language, "album.title")}
          </h2>
        ) : null}
        <Shift on={title !== null} offset={offset} height={layout.height}>
        {g.groups.map((grp) => (
          <div key={grp.index} className={styles.group} data-album-group={grp.index} data-album-grammar={grp.grammar} data-album-size={grp.size} data-album-group-status={grp.status}>
            {layout.prints
              .filter((p) => p.groupIndex === grp.index)
              .map((p) => {
                const m = media[p.mediaIndex];
                const name = p.caption?.lines.length ? p.caption.lines.map((l) => l.text).join(" ") : translateWith(language, "memory.position", { index: p.mediaIndex + 1, total: n });
                return (
                  <DynamicPolaroid
                    key={p.slot.slotId}
                    slot={p.slot}
                    layout={p.drawn}
                    src={m.src}
                    alt={m.alt}
                    variant={m.variant}
                    caption={p.caption}
                    captionFontSizePx={layout.captionFontPx}
                    qa={qa}
                    imageLoading={grp.index < eagerGroups ? "eager" : "lazy"}
                    {...(dark ? { theme: "dark" as const } : {})}
                    {...(onActivate ? { onActivate: () => onActivate(p.mediaId, p.mediaIndex), activateLabel: name } : {})}
                  />
                );
              })}
          </div>
        ))}
        {qa ? (
          <svg className={styles.qaLayer} viewBox={`0 0 ${A13_ALBUM_MOBILE_FRAME.width} ${layout.height}`} preserveAspectRatio="none" aria-hidden="true" data-testid="album-mobile-qa">
            {layout.materials.slice(1).map((m, i) => (
              <rect key={`fade${i}`} className={styles.qaFade} x={0} y={m.y} width={A13_ALBUM_MOBILE_FRAME.width} height={m.fadeIn} />
            ))}
            <line className={styles.qaEnd} x1={0} x2={A13_ALBUM_MOBILE_FRAME.width} y1={layout.paperBottom} y2={layout.paperBottom} />
            {g.groups.map((grp) => (
              <g key={grp.index}>
                <line className={styles.qaTop} x1={0} x2={A13_ALBUM_MOBILE_FRAME.width} y1={grp.visualTop} y2={grp.visualTop} />
                <text className={styles.qaLabel} x={8} y={grp.visualTop + 26}>
                  {`g${grp.index} · ${grp.grammar} · media ${grp.start + 1}–${grp.start + grp.size} · Δy ${grp.offsetY}${grp.status !== "PASS" ? ` · ${grp.status}` : ""}`}
                </text>
              </g>
            ))}
            {layout.prints.map((p) => (
              <text key={p.slot.slotId} className={styles.qaIndex} x={p.slot.center.x} y={p.slot.center.y}>
                {`${p.mediaIndex + 1}${p.role === "dominant" ? "★" : ""}`}
              </text>
            ))}
          </svg>
        ) : null}
        </Shift>
      </div>
    </section>
  );
}
