import type { MemorialContent } from "@/types/memorial";
import { isSongId } from "./song-rules";

/**
 * 07-MUSIQUE — `content.music` : la chanson choisie, par son seul identifiant.
 *
 * Titre, durée, fichier et déclaration restent dans la base
 * (`memorial_music`) ; le brouillon ne peut donc rien affirmer à leur sujet,
 * et la base refuse une référence qui n'est pas celle de cet hommage.
 */
export interface MemorialSongReference {
  trackId: string;
}

/** `null` : aucune chanson. Une valeur illisible compte comme aucune : jamais bloquante. */
export function readSongReference(content: MemorialContent): MemorialSongReference | null {
  const music = (content as Record<string, unknown>).music;
  if (typeof music !== "object" || music === null || Array.isArray(music)) return null;
  const { trackId } = music as { trackId?: unknown };
  return isSongId(trackId) ? { trackId } : null;
}

export function writeSongReference(content: MemorialContent, trackId: string | null): MemorialContent {
  const next: Record<string, unknown> = { ...content };
  if (trackId === null) delete next.music;
  else next.music = { trackId };
  return next as MemorialContent;
}
