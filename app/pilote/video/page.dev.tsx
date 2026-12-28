import { notFound } from "next/navigation";
import { isLanguage, type Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import { VIDEO_HOMMAGE_MAX_VIDEOS } from "@/lib/memorial/video/video-hommage";
import { VIDEO_COMPOSITIONS } from "@/config/video-compositions";
import { VideoPilot } from "./VideoPilot";

/**
 * VID-05A — banc d'essai de la rubrique « Des instants pour se souvenir ».
 *
 * Page de DÉVELOPPEMENT : fichier `page.dev.tsx`, routé par `next dev`
 * seulement (`next.config.ts`, `pageExtensionsFor`) ; absent de tout build
 * de production. `notFound()` reste une seconde barrière.
 *
 * La rubrique ne dépend pas de cette page : elle est montée ici exactement
 * comme le Builder la montera (`VideoHommageV1`), avec la démonstration
 * locale (`useLocalVideoCollection`). Aucun transfert, aucun service.
 *
 *   /pilote/video?variant=dark&w=390&n=3&state=ready
 *
 *   variant  light | dark
 *   w        largeur du conteneur en px CSS (Desktop dès w ≥ 1024)
 *   n        0 à 6 vidéos d'exemple sans fichier (mise en page ; 4 à 6 : « Voir plus de vidéos »)
 *   state    état des vidéos d'exemple : preparing | error | local-unavailable
 *   c        composition culturelle (13-B.11), ex. epure-juif ; `epure` : Épure universelle
 *   lang     fr (défaut) | en | es
 */
export default async function VideoHommagePilotPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : undefined);

  const variant: SkinVariant = one("variant") === "dark" ? "dark" : "light";
  const lang = one("lang");
  const language: Language = lang !== undefined && isLanguage(lang) ? lang : "fr";
  const width = Number(one("w")) || null;
  const count = Math.max(0, Math.min(VIDEO_HOMMAGE_MAX_VIDEOS, Number(one("n") ?? "0") || 0));
  const requestedState = one("state");
  const state = requestedState === "error" || requestedState === "local-unavailable" ? requestedState : "preparing";

  const requested = one("c") ?? "";
  const composition = Object.hasOwn(VIDEO_COMPOSITIONS, requested) ? (requested as keyof typeof VIDEO_COMPOSITIONS) : null;

  return <VideoPilot initial={{ variant, language, width, count, state, composition, dress: requested === "epure" ? "epure" : undefined }} />;
}
