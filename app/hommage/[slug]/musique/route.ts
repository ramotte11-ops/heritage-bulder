import type { NextRequest } from "next/server";
import { signPublicSong } from "@/lib/memorial/music/server-songs";
import { isPublicSlugShape } from "@/lib/memorial/public/read-public-memorial";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";

/**
 * 07-MUSIQUE — la chanson d'un hommage publié. À chaque demande, la base
 * redit si elle peut être entendue (publiée, Premium en vigueur, ni suspendue
 * ni retirée) ; le navigateur ne reçoit qu'une adresse signée de courte durée,
 * jamais mise en cache. Une seule réponse pour tout refus, sans motif.
 */
const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer" };

export async function GET(_request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  try {
    const url = !isPublicSlugShape(slug) ? null : await signPublicSong(createServiceRoleSupabaseClient(), slug);
    if (url !== null) return new Response(null, { status: 302, headers: { ...NO_STORE, Location: url } });
  } catch {
    console.error("Memorial music: public signature unavailable");
    return new Response(null, { status: 503, headers: NO_STORE });
  }
  return new Response(null, { status: 404, headers: NO_STORE });
}
