import { unstable_rethrow } from "next/navigation";
import { MEDIA_BUCKET, MEDIA_READ_URL_TTL_SECONDS } from "@/config/media";
import { cleanSongs } from "@/lib/memorial/music/server-songs";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { requireAdminForRequest, requireAdminIdentityForRequest } from "./admin-session";
import { reading, type Reading } from "./dashboard-session";
import { MUSIC_PAGE_SIZE, type AdminMusicPage, type MusicIntervention, type MusicInterventionOutcome } from "./memorial-music";

/**
 * SERVER ONLY. 07-MUSIQUE — la seule entrée de l'administration musicale. Le
 * contrôle est à l'intérieur, comme dans ./admin-session.ts ; l'identité vient
 * de la session, et chaque intervention est écrite dans admin_audit_events par
 * la même transaction.
 */
export async function loadMemorialMusic(search: string | null, page: number): Promise<{ status: "denied" } | Reading<AdminMusicPage>> {
  if ((await requireAdminForRequest()).status !== "granted") return { status: "denied" };
  const read = async (number: number) => {
    const { data, error } = await createServiceRoleSupabaseClient().rpc("admin_music_read_v1", {
      p_search: search, p_limit: MUSIC_PAGE_SIZE, p_offset: (number - 1) * MUSIC_PAGE_SIZE,
    });
    if (error) throw error;
    const { total, items, listens } = data as Pick<AdminMusicPage, "total" | "items" | "listens">;
    return { total, items, listens, page: number, pageCount: Math.max(1, Math.ceil(total / MUSIC_PAGE_SIZE)) };
  };
  return reading("memorial music", async () => {
    const first = await read(page);
    return page > first.pageCount ? read(first.pageCount) : first;
  });
}

export async function moderateMemorialMusic(
  input: { memorialId: string; action: MusicIntervention; musicId: string | null; note: string | null },
): Promise<MusicInterventionOutcome> {
  try {
    const gate = await requireAdminIdentityForRequest();
    if (gate.status !== "granted") return "denied";
    const { data, error } = await createServiceRoleSupabaseClient().rpc("admin_music_moderate_v1", {
      p_memorial_id: input.memorialId, p_admin_auth_user_id: gate.adminAuthUserId,
      p_action: input.action, p_music_id: input.musicId, p_note: input.note,
    });
    if (error) throw error;
    // Retirée, la chanson n'est déjà plus lisible ; son fichier part tout de
    // suite si possible, sinon au nettoyage horaire.
    if (data === "done" && input.action === "withdraw") {
      await cleanSongs(createServiceRoleSupabaseClient({ confirmStorageDeletion: true }), { memorialId: input.memorialId, limit: 5 })
        .catch(() => console.error("Memorial music: withdrawn file left to the hourly cleanup"));
    }
    return data === "done" || data === "unchanged" || data === "not_found" ? data : "failed";
  } catch (error) {
    unstable_rethrow(error);
    console.error("Admin music intervention failed:", input.action);
    return "failed";
  }
}

/** Écouter la musique contestée : adresse de cinq minutes, administration seule. */
export async function signMemorialMusicForAdmin(memorialId: string, musicId: string): Promise<string | null> {
  if ((await requireAdminForRequest()).status !== "granted") return null;
  // Le chemin est fixé par la base (contrainte memorial_music_path) ; un fichier effacé ne se signe pas.
  const { data } = await createServiceRoleSupabaseClient().storage.from(MEDIA_BUCKET)
    .createSignedUrl(`${memorialId}/${musicId}/song.mp3`, MEDIA_READ_URL_TTL_SECONDS);
  return data?.signedUrl ?? null;
}
