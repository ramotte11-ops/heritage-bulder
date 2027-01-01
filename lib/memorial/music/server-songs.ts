import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Language } from "@/config/languages";
import { MEDIA_BUCKET, MEDIA_READ_URL_TTL_SECONDS } from "@/config/media";
import { SupabaseMediaObjectStore } from "@/lib/adapters/supabase/media-object-store";
import { signPublicStorageRead } from "@/lib/memorial/public/public-media-term";
import { checkSongFile } from "./mp3-frames";
import type { RightsDeclarationVersion } from "./rights-declaration";
import { readSongReference } from "./song-content";
import { isSongId, songTitleFrom } from "./song-rules";
import type { MemorialContent } from "@/types/memorial";

/**
 * 07-MUSIQUE — le côté SERVEUR de la chanson. Les tables musicales sont
 * fermées à tous les rôles : seules leurs fonctions SQL, appelées avec la clé
 * de service, les lisent et les écrivent, et chacune revérifie le propriétaire.
 * L'appelant a déjà rejoué la session (`authorizeMemorialForRequest`).
 */
type Client = SupabaseClient;

export interface OwnerSong {
  id: string;
  title: string | null;
  durationMs: number;
  storagePath: string;
  /** Le fichier est là et peut être publié. */
  usable: boolean;
  /** Retirée de cet hommage par HERITAGE. */
  withdrawn: boolean;
}

export interface OwnerSongState {
  /** La musique de cet hommage est suspendue par HERITAGE. */
  suspended: boolean;
  /** La chanson de la copie publiée, s'il y en a une. */
  publishedId: string | null;
  /** Celle du brouillon. */
  song: OwnerSong | null;
}

export async function readOwnerSong(client: Pick<Client, "rpc">, memorialId: string, ownerId: string): Promise<OwnerSongState> {
  const { data, error } = await client.rpc("read_memorial_music_v1", { p_memorial_id: memorialId, p_owner_id: ownerId });
  if (error) throw error;
  if (data === null) throw new Error("Memorial music refused");
  const { suspended, publishedId, draft } = data as {
    suspended: boolean;
    publishedId: string | null;
    draft: { id: string; title: string | null; durationMs: number; storagePath: string; available: boolean; withdrawn: boolean } | null;
  };
  return {
    suspended,
    publishedId,
    song: draft === null ? null : {
      id: draft.id, title: draft.title, durationMs: draft.durationMs, storagePath: draft.storagePath,
      usable: draft.available && !draft.withdrawn, withdrawn: draft.withdrawn,
    },
  };
}

/**
 * La chanson du brouillon telle que la publication peut la prendre : `null`
 * s'il n'y en a pas, ou si elle a été retirée. Aucune lecture sans chanson.
 */
export async function readPublicationSong(
  /** Ouvert seulement s'il y a une chanson à lire. */
  client: () => Pick<Client, "rpc">,
  { memorialId, ownerId, draft }: { memorialId: string; ownerId: string; draft: MemorialContent },
): Promise<{ id: string | null; suspended: boolean }> {
  const reference = readSongReference(draft);
  if (reference === null) return { id: null, suspended: false };
  const { song, suspended } = await readOwnerSong(client(), memorialId, ownerId);
  return { id: song?.usable && song.id === reference.trackId ? song.id : null, suspended };
}

export type SaveSongResult =
  | { status: "saved"; id: string; title: string | null; durationMs: number }
  | { status: "refused"; reason: "not_song" | "too_large" | "withdrawn" | "too_many" };

/**
 * Le fichier est contrôlé octet par octet, puis réservé, rangé, et déclaré
 * utilisable avec la preuve de la déclaration, dans cet ordre : rien ne peut
 * être rangé sans être connu de la base, ni publié sans déclaration. Une étape
 * qui échoue laisse une réservation, que le nettoyage horaire efface.
 */
export async function saveSong(
  client: Client,
  input: { memorialId: string; ownerId: string; authUserId: string; bytes: Uint8Array; fileName: unknown; declaration: RightsDeclarationVersion; language: Language },
): Promise<SaveSongResult> {
  const check = checkSongFile(input.bytes);
  if (!check.ok) return { status: "refused", reason: check.reason };
  const title = songTitleFrom(input.fileName);
  const begun = await client.rpc("begin_memorial_music_v1", {
    p_memorial_id: input.memorialId, p_owner_id: input.ownerId,
    p_sha256: createHash("sha256").update(input.bytes).digest("hex"),
    p_size_bytes: input.bytes.length, p_duration_ms: check.durationMs, p_title: title,
  });
  if (begun.error) throw begun.error;
  const { outcome, id, storagePath } = begun.data as { outcome: "reserved" | "withdrawn" | "too_many"; id: string; storagePath: string };
  if (outcome !== "reserved") return { status: "refused", reason: outcome };

  // Cache court : une adresse déjà servie lui survit d'autant moins après une suspension.
  const { error } = await client.storage.from(MEDIA_BUCKET).upload(storagePath, input.bytes, { contentType: "audio/mpeg", cacheControl: "300", upsert: false });
  if (error) throw error;
  const completed = await client.rpc("complete_memorial_music_v1", {
    p_music_id: id, p_memorial_id: input.memorialId, p_owner_id: input.ownerId, p_auth_user_id: input.authUserId,
    p_text_version: input.declaration, p_language: input.language,
  });
  if (completed.error) throw completed.error;
  if (completed.data !== true) throw new Error("Memorial music not completed");
  return { status: "saved", id, title, durationMs: check.durationMs };
}

/** Lecture de courte durée, pour la famille seule. */
export function signOwnerSong(client: Client, storagePath: string): Promise<string> {
  return new SupabaseMediaObjectStore(client).createReadUrl({ path: storagePath, expiresInSeconds: MEDIA_READ_URL_TTL_SECONDS });
}

/**
 * La chanson que la visite publique peut entendre, ou `null` : publiée,
 * Premium, visible, ni suspendue ni retirée, sous le plafond d'écoutes — la
 * base décide à chaque lecture.
 * Une panne ne retient jamais l'hommage : il s'ouvre, en silence.
 */
export async function readPublicSong(
  client: Pick<Client, "rpc">,
  slug: string,
  decide: "read_public_memorial_music_v1" | "issue_public_memorial_music_v1" = "read_public_memorial_music_v1",
): Promise<{ id: string; storagePath: string } | null> {
  const { data, error } = await client.rpc(decide, { p_slug: slug });
  if (error) {
    console.error("Memorial music: public read unavailable");
    return null;
  }
  const row = Array.isArray(data) && data.length === 1 ? (data[0] as { music_id: string; storage_path: string }) : null;
  return row !== null && isSongId(row.music_id) ? { id: row.music_id, storagePath: row.storage_path } : null;
}

/**
 * Adresse de lecture publique : droits relus avant ET après la signature,
 * jamais au-delà du terme Premium. Chaque adresse délivrée compte une écoute.
 */
export async function signPublicSong(client: Client, slug: string): Promise<string | null> {
  const song = await readPublicSong(client, slug, "issue_public_memorial_music_v1");
  if (song === null) return null;
  const store = new SupabaseMediaObjectStore(client);
  const url = await signPublicStorageRead({
    client, slug,
    sign: (ttl = MEDIA_READ_URL_TTL_SECONDS) => store.createReadUrl({ path: song.storagePath, expiresInSeconds: ttl }),
  });
  return url !== null && (await readPublicSong(client, slug))?.id === song.id ? url : null;
}

/**
 * Efface les fichiers devenus inutiles : import abandonné, chanson remplacée,
 * retirée ou jamais gardée. Un échec est réessayé plus tard par la base.
 */
export async function cleanSongs(client: Client, options: { memorialId?: string; limit: number }): Promise<{ removed: number; failed: number }> {
  const { data, error } = await client.rpc("claim_memorial_music_cleanup_v1", { p_memorial_id: options.memorialId ?? null, p_limit: options.limit });
  // La migration vient avant le code ; sans elle, il n'y a rien à nettoyer.
  if (error?.code === "PGRST202") return { removed: 0, failed: 0 };
  if (error) throw error;
  const store = new SupabaseMediaObjectStore(client);
  let removed = 0;
  let failed = 0;
  for (const claim of data as { music_id: string; storage_path: string; claim: string }[]) {
    const gone = await store.removeObject({ path: claim.storage_path }).then(() => true, () => false);
    const finished = await client.rpc("finish_memorial_music_cleanup_v1", { p_music_id: claim.music_id, p_claim: claim.claim, p_removed: gone });
    if (gone && !finished.error) removed += 1;
    else failed += 1;
  }
  return { removed, failed };
}
