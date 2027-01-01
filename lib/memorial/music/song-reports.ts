import type { SupabaseClient } from "@supabase/supabase-js";
import { isPublicSlugShape } from "@/lib/memorial/public/read-public-memorial";

/**
 * 07-MUSIQUE — signaler la musique d'un hommage publié. Rien n'est demandé de
 * plus que le motif ; message et adresse sont facultatifs, lus par la seule
 * administration, effacés douze mois après la clôture. La base décide :
 * plafonds par hommage et pour l'ensemble du site.
 */
export const SONG_REPORT_REASONS = ["rights", "inappropriate", "other"] as const;
export type SongReportReason = (typeof SONG_REPORT_REASONS)[number];
export const SONG_REPORT_MESSAGE_MAX = 1000;
export const SONG_REPORT_CONTACT_MAX = 254;

export const SONG_REPORT_OUTCOMES = ["recorded", "limited", "unavailable", "failed"] as const;
export type SongReportOutcome = (typeof SONG_REPORT_OUTCOMES)[number];

/** Texte libre d'un inconnu : sans caractère de contrôle, borné, ou rien. */
function plain(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.normalize("NFC").replace(/\r\n?/g, "\n").replace(/[^\P{Cc}\n]/gu, "").trim();
  return text === "" ? null : [...text].slice(0, max).join("");
}

export async function reportSong(
  client: Pick<SupabaseClient, "rpc">,
  input: { slug: unknown; reason: unknown; message: unknown; contact: unknown },
): Promise<SongReportOutcome> {
  const reason = SONG_REPORT_REASONS.find((known) => known === input.reason);
  if (!isPublicSlugShape(input.slug)) return "unavailable";
  if (reason === undefined) return "failed";
  const contact = plain(input.contact, SONG_REPORT_CONTACT_MAX)?.replace(/\n/g, " ") ?? null;
  const { data, error } = await client.rpc("report_memorial_music_v1", {
    p_slug: input.slug, p_reason: reason,
    p_message: plain(input.message, SONG_REPORT_MESSAGE_MAX),
    p_contact: contact !== null && contact.length >= 3 ? contact : null,
  });
  if (error) {
    // Jamais le contenu du signalement dans les journaux.
    console.error("Music report not recorded:", error.code);
    return "failed";
  }
  return SONG_REPORT_OUTCOMES.find((known) => known === data) ?? "failed";
}
