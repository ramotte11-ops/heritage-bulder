import { notFound } from "next/navigation";
import { artisticAmbiance, artisticIdentity, galleryCompositionOf, isArtisticIdentityId } from "@/config/artistic-catalogue";
import { isLanguage } from "@/config/languages";
import { GalleryIntemporel } from "@/components/memorial/gallery/GalleryIntemporel";
import { A13_PILOT_MEDIA } from "@/lib/memorial/gallery/a13-pilot-fixtures";
import type { A13FamilyMedia } from "@/lib/memorial/gallery/gallery-desktop-runtime";
import { GALLERY_HERITAGE_TEXTS } from "@/lib/memorial/assembly/renderer-adapters";
import { translateWith } from "@/lib/i18n/translate";

/**
 * 13-B.08 — banc d'essai de la Galerie. Page de DÉVELOPPEMENT
 * (`page.dev.tsx` : absente de tout build de production). Aucune écriture,
 * aucun mémorial réel ; photographies d'essai du pilote A13.
 *
 *   /pilote/galeries?identity=epure-juif&count=9&captions=1
 *   /pilote/galeries?identity=epure-juif&photos=[["/pilot/x.jpg",1200,1600,"Légende"]]
 */
type Photo = [src: string, width: number, height: number, caption: string | null];

export default async function GalleryPilotPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const params = await searchParams;
  const one = (key: string): string | null => (typeof params[key] === "string" && params[key] !== "" ? (params[key] as string) : null);

  const id = one("identity") ?? "intemporel-universel";
  if (!isArtisticIdentityId(id)) notFound();
  const identity = artisticIdentity(id);
  const lang = one("lang");
  const language = lang !== null && isLanguage(lang) ? lang : ("fr" as const);
  const texts = GALLERY_HERITAGE_TEXTS[language] ?? GALLERY_HERITAGE_TEXTS.fr!;

  const pilot: Photo[] = A13_PILOT_MEDIA.map((m) => [m.src, m.width, m.height, one("captions") ? m.captions["24"] : null]);
  const photos = (JSON.parse(one("photos") ?? "null") as Photo[] | null) ?? pilot;
  const count = Number(one("count") ?? photos.length);
  const media: A13FamilyMedia[] = Array.from({ length: count }, (_, index) => {
    const [src, width, height, caption] = photos[index % photos.length];
    return { mediaId: `pilote-${index}`, src, alt: caption ?? translateWith(language, "memory.position", { index: index + 1, total: count }), width, height, focal: null, caption };
  });

  return (
    <GalleryIntemporel
      media={media}
      theme={artisticAmbiance(identity, one("variant") === "dark" ? "dark" : "light") ?? "light"}
      title={texts.title}
      subtitle={texts.subtitle}
      language={language}
      {...(identity.collection === "epure" ? { collection: "epure" as const } : {})}
      composition={galleryCompositionOf(identity) ?? undefined}
    />
  );
}
