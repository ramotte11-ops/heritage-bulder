"use server";

import { redirect } from "next/navigation";
import { reportSong } from "@/lib/memorial/music/song-reports";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";

/** 07-MUSIQUE — un visiteur anonyme signale la musique : tout argument peut être forgé, la base décide. */
export async function reportSongAction(slug: string, form: FormData): Promise<void> {
  const outcome = await reportSong(createServiceRoleSupabaseClient(), {
    slug, reason: form.get("reason"), message: form.get("message"), contact: form.get("contact"),
  });
  redirect(`/hommage/${encodeURIComponent(slug)}/musique/signaler?suite=${outcome}`);
}
