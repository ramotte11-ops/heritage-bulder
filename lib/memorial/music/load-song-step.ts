import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { readOwnerSong } from "./server-songs";
import { songAddress } from "./song-transfer";

/**
 * 07-MUSIQUE — ce que l'étape A17 montre à l'ouverture. `memorialId` et
 * `ownerId` viennent de la session déjà validée ; la base revérifie. Une
 * lecture impossible n'arrête jamais le parcours : l'étape reste ouverte.
 * Aucun chemin de stockage ne quitte le serveur.
 */
export async function loadSongStep(memorialId: string, ownerId: string) {
  const address = songAddress(memorialId);
  try {
    const { song, publishedId, suspended } = await readOwnerSong(createServiceRoleSupabaseClient(), memorialId, ownerId);
    return {
      address,
      suspended,
      published: publishedId !== null,
      song: song === null ? null : { id: song.id, title: song.title, durationMs: song.durationMs, usable: song.usable, withdrawn: song.withdrawn },
    };
  } catch {
    return { address, suspended: false, published: false, song: "unreachable" as const };
  }
}
