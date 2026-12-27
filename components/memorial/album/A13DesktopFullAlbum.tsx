"use client";

import { useMemo, useRef } from "react";
import type { AlbumTheme } from "@/config/album-a13-dark-material";
import type { Language } from "@/config/languages";
import { readableAlbum } from "@/lib/memorial/album/album-descents";
import { captionAlbum } from "@/lib/memorial/album/album-layout";
import { useCaptionMeasurer } from "@/lib/memorial/gallery/use-caption-measurer";
import type { A13FamilyMedia } from "@/lib/memorial/gallery/gallery-desktop-runtime";
import { familyMediaVariant } from "@/lib/memorial/gallery/album-lot-types";
import { A13CaptionFontProbe } from "@/components/memorial/gallery/A13GalleryScene";
import { AlbumMemoryTable } from "@/components/memorial/album/AlbumMemoryTable";
import { useAlbumMedia, useFamilyAlbum } from "@/components/memorial/album/use-family-album";
import { ComposingNotice } from "@/components/memorial/ComposingNotice";
import { translate } from "@/lib/i18n/translate";
import { useMemoryViewer, type ViewerReport } from "@/components/memorial/viewer/MemoryViewer";

/**
 * A13 Full Album Desktop — the functional section: ALL the family media, in
 * family order, laid out by the GREEN Album runtime (`layoutAlbum`, Light
 * V1.2 geometry, Dark material only), every print opening the shared
 * Viewer Desktop V2 (origin Album). It is what the Gallery's Signature 7+
 * CTA leads to: the six memories shown in the Gallery are part of it, no
 * media is lost, duplicated or reordered.
 */

export interface A13DesktopFullAlbumProps {
  media: readonly A13FamilyMedia[];
  theme: AlbumTheme;
  /** Language of the product text (Album and Viewer — i18n, dette D5). Family content is never translated. */
  language: Language;
  onViewerReport?: (report: ViewerReport) => void;
  /** Host-owned Viewer: when given, a print asks the host to open the Viewer (origin Album) instead of this section's own — so it outlives a family switch. */
  onOpenMemory?: (mediaIndex: number) => void;
  /** Recette Builder V1 — the « Galerie de souvenirs » title above the table (product host). */
  withTitle?: boolean;
}

export function A13DesktopFullAlbum({ media, theme, language, onViewerReport, onOpenMemory, withTitle = false }: A13DesktopFullAlbumProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const font = useCaptionMeasurer(rootRef);
  const viewer = useMemoryViewer(onViewerReport);
  // 13-B.13 — captions covered by the next print: the page grows until they show.
  // 13-B.14 — the geometry comes from the Worker, once per sequence of sizes; the captions are laid here, with the page's font.
  const albumMedia = useAlbumMedia(media);
  const geometry = useFamilyAlbum("desktop", albumMedia);
  const layout = useMemo(() => geometry && readableAlbum(captionAlbum(geometry, albumMedia.map((m) => m.caption), font?.measurer ?? null)), [geometry, albumMedia, font]);

  return (
    <div ref={rootRef} data-testid="a13-desktop-full-album" data-album-count={media.length} data-album-status={layout?.status ?? "pending"} aria-busy={layout ? undefined : true}>
      <A13CaptionFontProbe />
      {!layout ? <ComposingNotice label={translate(language, "common.pleaseWait")} below /> : layout.status === "ALBUM_ABSENT" ? null : (
        <AlbumMemoryTable
          layout={layout}
          media={media.map((m) => ({ mediaId: m.mediaId, src: m.src, alt: m.alt, variant: familyMediaVariant(m) }))}
          theme={theme}
          language={language}
          withTitle={withTitle}
          onActivate={(_mediaId, mediaIndex) => {
            if (onOpenMemory) return onOpenMemory(mediaIndex);
            const m = media[mediaIndex];
            viewer.open({ mediaId: m.mediaId, src: m.src, alt: m.alt, naturalWidth: m.width, naturalHeight: m.height, caption: m.caption }, theme, "album", language);
          }}
        />
      )}
      {viewer.node}
    </div>
  );
}
