"use server";

import { revalidatePath } from "next/cache";
import { isMusicUuid, MUSIC_INTERVENTIONS, MUSIC_NOTE_MAX, type MusicInterventionOutcome } from "@/lib/admin/memorial-music";
import { moderateMemorialMusic } from "@/lib/admin/memorial-music-session";

/** Seuls les champs nommés sont lus. Qui intervient vient de la session. */
export async function moderateMusicAction(_previous: MusicInterventionOutcome | null, form: FormData): Promise<MusicInterventionOutcome> {
  const memorialId = form.get("memorialId");
  const musicId = form.get("musicId");
  const note = form.get("note");
  const action = MUSIC_INTERVENTIONS.find((known) => known === form.get("action"));
  if (!isMusicUuid(memorialId) || action === undefined || (action === "withdraw") !== isMusicUuid(musicId)) return "failed";
  const outcome = await moderateMemorialMusic({
    memorialId, action, musicId: isMusicUuid(musicId) ? musicId : null,
    note: typeof note === "string" && note.trim() !== "" ? [...note.trim()].slice(0, MUSIC_NOTE_MAX).join("") : null,
  });
  if (outcome === "done") revalidatePath("/admin/musique");
  return outcome;
}
