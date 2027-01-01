import { isMusicUuid } from "@/lib/admin/memorial-music";
import { signMemorialMusicForAdmin } from "@/lib/admin/memorial-music-session";

/** 07-MUSIQUE — l'écoute d'une musique contestée. Même 404 que le reste de l'administration. */
export async function GET(_request: Request, { params }: { params: Promise<{ memorialId: string; musicId: string }> }) {
  const { memorialId, musicId } = await params;
  const url = isMusicUuid(memorialId) && isMusicUuid(musicId) ? await signMemorialMusicForAdmin(memorialId, musicId) : null;
  return new Response(null, {
    status: url === null ? 404 : 302,
    headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", ...(url === null ? {} : { Location: url }) },
  });
}
