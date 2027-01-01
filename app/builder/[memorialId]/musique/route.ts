import { isLanguage } from "@/config/languages";
import { authorizeMemorialForRequest, getHeritageActor } from "@/lib/auth/heritage-session";
import { cleanSongs, readOwnerSong, saveSong, signOwnerSong } from "@/lib/memorial/music/server-songs";
import { CURRENT_RIGHTS_DECLARATION } from "@/lib/memorial/music/rights-declaration";
import { SONG_DETAILS_HEADER } from "@/lib/memorial/music/song-transfer";
import { SONG_MAX_BYTES } from "@/lib/memorial/music/song-rules";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";

/**
 * 07-MUSIQUE — la chanson de CET hommage, pour sa famille seule.
 *
 * - `GET` : la réécouter (adresse de lecture de cinq minutes) ;
 * - `POST` : enregistrer le fichier préparé, avec la déclaration acceptée ;
 * - `DELETE` : effacer les fichiers que l'hommage n'utilise plus.
 *
 * La session et la propriété sont rejouées à chaque appel, avant de lire le
 * moindre octet ; tout refus donne la même réponse. Le type `audio/mpeg` et
 * l'en-tête propre empêchent une autre page web de déclencher l'envoi.
 */
export const dynamic = "force-dynamic";

const PRIVATE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const refused = () => new Response(null, { status: 404, headers: PRIVATE });
const answer = (body: object, status = 200) => Response.json(body, { status, headers: PRIVATE });

type Context = { params: Promise<{ memorialId: string }> };

function fromAnotherSite(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  return site !== null && site !== "same-origin" && site !== "none";
}

export async function GET(_request: Request, { params }: Context) {
  const access = await authorizeMemorialForRequest((await params).memorialId);
  if (access.status !== "granted") return refused();
  const client = createServiceRoleSupabaseClient();
  const { song } = await readOwnerSong(client, access.memorialId, access.ownerId);
  if (song === null || !song.usable) return refused();
  return new Response(null, { status: 302, headers: { ...PRIVATE, Location: await signOwnerSong(client, song.storagePath) } });
}

export async function POST(request: Request, { params }: Context) {
  if (fromAnotherSite(request) || request.headers.get("content-type") !== "audio/mpeg") return refused();
  const { memorialId } = await params;
  const [actor, access] = await Promise.all([getHeritageActor(), authorizeMemorialForRequest(memorialId)]);
  if (access.status !== "granted" || actor.identity === null) return refused();

  const details = readDetails(request.headers.get(SONG_DETAILS_HEADER));
  // La déclaration acceptée doit être celle en vigueur, mot pour mot.
  if (details === null) return answer({ status: "refused", reason: "declaration" }, 400);
  const bytes = await readBounded(request, SONG_MAX_BYTES);
  if (bytes === null) return answer({ status: "refused", reason: "too_large" }, 413);
  try {
    const result = await saveSong(createServiceRoleSupabaseClient(), {
      memorialId: access.memorialId, ownerId: access.ownerId, authUserId: actor.identity.id, bytes, ...details,
    });
    return answer(result, result.status === "saved" ? 200 : 422);
  } catch {
    console.error("Memorial music: the song could not be saved");
    return answer({ status: "failed" }, 503);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  if (fromAnotherSite(request)) return refused();
  const access = await authorizeMemorialForRequest((await params).memorialId);
  if (access.status !== "granted") return refused();
  // Au mieux : ce qui reste est repris par le nettoyage horaire.
  await cleanSongs(createServiceRoleSupabaseClient({ confirmStorageDeletion: true }), { memorialId: access.memorialId, limit: 5 }).catch(() => null);
  return new Response(null, { status: 204, headers: PRIVATE });
}

function readDetails(header: string | null) {
  try {
    const { fileName, declaration, language } = JSON.parse(decodeURIComponent(header ?? "")) as Record<string, unknown>;
    if (declaration !== CURRENT_RIGHTS_DECLARATION || typeof language !== "string" || !isLanguage(language)) return null;
    return { fileName, declaration: CURRENT_RIGHTS_DECLARATION, language };
  } catch {
    return null;
  }
}

/** Le corps, abandonné dès qu'il dépasse le poids permis, quoi qu'annonce son en-tête. */
async function readBounded(request: Request, limit: number): Promise<Uint8Array | null> {
  if (request.body === null) return new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
