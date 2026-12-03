import type { SupabaseClient } from "@supabase/supabase-js";
import { readPublicMediaTerm } from "../../public/public-media-term";
import { signedVideoPlayback, type SignedPlaybackKey, type SignedVideoPlayback } from "./mux-playback";
import { readMuxHostingConfig } from "./mux-config";
import { VIDEO_CAPACITY, VIDEO_SCENE_SIZE } from "../video-capacity";
import type { PublicVideoDeferredMap, PublicVideoPlaybackMap } from "../video-section";

/**
 * SERVER ONLY. VID-07 — lecture PUBLIQUE des vidéos d'un hommage.
 * VID-08 — branchée à la page publique `/hommage/[slug]`.
 * 10-B3-D — signature des vidéos supplémentaires À LA DEMANDE.
 *
 * La base ne rend une vidéo que si l'hommage est PUBLIÉ, en offre COMPLÈTE,
 * publiquement visible, si la vidéo est dans la copie publiée ET si sa
 * version était déjà prête au moment de cette publication
 * (read_public_memorial_videos_v1, règle VID-08) : une vidéo devenue prête
 * plus tard n'est jamais publiée d'elle-même. Chaque adresse est signée,
 * plafonnée à 720p et de courte durée. Une vidéo non publiée n'a aucune
 * adresse.
 *
 * 10-B3-D : à l'affichage de la page, seules les vidéos de la présentation
 * principale (les trois premières de la copie publiée) sont signées. Les
 * suivantes ne sont décrites que par leur identifiant et leur durée : aucune
 * adresse, aucune vignette. Elles ne sont signées que sur demande du
 * visiteur (« Voir plus de vidéos »), après une NOUVELLE lecture des droits,
 * de la version publiée et de l'échéance (`loadMorePublicVideos`).
 */

export interface PublicMemorialVideo {
  draftVideoId: string;
  durationSeconds: number;
  playback: SignedVideoPlayback;
}

interface AuthorizedVideo {
  draftVideoId: string;
  playbackId: string;
  durationMs: number;
}

/** Les vidéos autorisées POUR CETTE LECTURE et l'échéance de lecture ; `null` : rien n'est lisible. */
async function readAuthorizedVideos(client: SupabaseClient, slug: string): Promise<{ videos: AuthorizedVideo[]; expiresAtSeconds: number | undefined } | null> {
  const { data, error } = await client.rpc("read_public_memorial_videos_v1", { p_slug: slug });
  if (error) throw new Error("Public video read failed.");
  const rows = Array.isArray(data) ? (data as { draft_video_id: unknown; playback_id: unknown; verified_duration_ms: unknown }[]) : [];
  if (rows.length === 0) return null;
  const deadline = await readPublicMediaTerm(client, slug);
  if (deadline === undefined) return null;
  const videos = rows.flatMap((row) => {
    if (typeof row.draft_video_id !== "string" || typeof row.playback_id !== "string") return [];
    const durationMs = Number(row.verified_duration_ms);
    if (!Number.isFinite(durationMs) || durationMs <= 0) return [];
    return [{ draftVideoId: row.draft_video_id, playbackId: row.playback_id, durationMs }];
  });
  return { videos, expiresAtSeconds: deadline === null ? undefined : Math.floor(deadline / 1000) };
}

function signVideos(
  videos: readonly AuthorizedVideo[],
  input: { key: SignedPlaybackKey; now?: () => number; mp4Available: boolean; expiresAtSeconds: number | undefined },
): PublicMemorialVideo[] {
  const now = input.now ?? Date.now;
  const { expiresAtSeconds } = input;
  return videos.flatMap((video) => {
    const nowMs = now();
    if (expiresAtSeconds !== undefined && expiresAtSeconds <= Math.floor(nowMs / 1000)) return [];
    const playback = signedVideoPlayback({
      key: input.key,
      playbackId: video.playbackId,
      durationMs: video.durationMs,
      nowMs,
      mp4Available: input.mp4Available,
      expiresAtSeconds,
    });
    if (expiresAtSeconds !== undefined && now() >= expiresAtSeconds * 1000) return [];
    return [{ draftVideoId: video.draftVideoId, durationSeconds: video.durationMs / 1000, playback }];
  });
}

export async function readPublicMemorialVideos(input: {
  client: SupabaseClient;
  slug: string;
  key: SignedPlaybackKey;
  now?: () => number;
  mp4Available: boolean;
  /** 10-B3-D — ne signer que ces vidéos (absent : toutes les vidéos autorisées). */
  only?: ReadonlySet<string>;
}): Promise<PublicMemorialVideo[]> {
  const authorized = await readAuthorizedVideos(input.client, input.slug);
  if (authorized === null) return [];
  const only = input.only;
  const videos = only === undefined ? authorized.videos : authorized.videos.filter((video) => only.has(video.draftVideoId));
  return signVideos(videos, { ...input, expiresAtSeconds: authorized.expiresAtSeconds });
}

function signingInput(env: Readonly<Record<string, string | undefined>>) {
  const config = readMuxHostingConfig(env);
  if (config.status !== "configured") return null;
  return {
    key: { keyId: config.config.signingKeyId, privateKeyPem: config.config.signingPrivateKeyPem },
    mp4Available: env.HERITAGE_VIDEO_MP4_FALLBACK === "enabled",
  };
}

function toPlaybackMap(videos: readonly PublicMemorialVideo[]): PublicVideoPlaybackMap {
  return Object.fromEntries(videos.map((video) => [video.draftVideoId, { ...video.playback, durationSeconds: video.durationSeconds }]));
}

/** Les vidéos d'UNE visite : les lectures signées de la scène et les vidéos supplémentaires, non signées. */
export interface PublicVideoVisit {
  playback: PublicVideoPlaybackMap;
  deferred: PublicVideoDeferredMap;
}

const NO_VIDEO: PublicVideoVisit = Object.freeze({ playback: {}, deferred: {} });

/**
 * VID-08 / 10-B3-D — les vidéos d'UNE visite de la page publique. `order` :
 * l'ordre de la copie publiée. Les trois premières vidéos autorisées dans
 * cet ordre sont signées ; les suivantes sont seulement décrites (durée
 * mesurée), sans adresse. Hébergement non configuré, erreur de lecture :
 * aucune vidéo (la rubrique n'est pas dessinée), sans détail dans les
 * journaux.
 */
export async function loadPublicVideoVisit(input: {
  slug: string;
  client: SupabaseClient;
  order: readonly string[];
  env?: Readonly<Record<string, string | undefined>>;
  now?: () => number;
}): Promise<PublicVideoVisit> {
  const signing = signingInput(input.env ?? process.env);
  if (signing === null) return NO_VIDEO;
  try {
    const authorized = await readAuthorizedVideos(input.client, input.slug);
    if (authorized === null) return NO_VIDEO;
    const byId = new Map(authorized.videos.map((video) => [video.draftVideoId, video]));
    // Une vidéo autorisée absente de la copie publiée n'est jamais dessinée : elle n'est ni signée ni décrite.
    const ordered = [...new Set(input.order)].flatMap((id) => {
      const video = byId.get(id);
      return video === undefined ? [] : [video];
    });
    const scene = ordered.slice(0, VIDEO_SCENE_SIZE);
    const signed = signVideos(scene, { ...signing, now: input.now, expiresAtSeconds: authorized.expiresAtSeconds });
    // Échéance atteinte pendant la signature : rien n'est lisible, rien n'est proposé.
    if (signed.length < scene.length) return NO_VIDEO;
    const deferred = Object.fromEntries(ordered.slice(VIDEO_SCENE_SIZE).map((video) => [video.draftVideoId, { durationSeconds: video.durationMs / 1000 }]));
    return { playback: toPlaybackMap(signed), deferred };
  } catch {
    console.error("Video: public read unavailable");
    return NO_VIDEO;
  }
}

/**
 * 10-B3-D — les vidéos supplémentaires demandées par le visiteur (« Voir
 * plus de vidéos »). Chaque appel RELIT les droits (hommage publié, offre
 * complète, visible, non clos), la version publiée et l'échéance de
 * lecture : l'identifiant fourni par le navigateur n'est jamais une
 * autorisation. Seules les vidéos demandées ET autorisées à cet instant
 * sont signées ; les autres sont absentes. Au plus `complete_video_slots`
 * identifiants par demande. Aucune lecture autorisée : `{}`.
 */
export async function loadMorePublicVideos(input: {
  slug: string;
  client: SupabaseClient;
  ids: readonly unknown[];
  env?: Readonly<Record<string, string | undefined>>;
  now?: () => number;
}): Promise<PublicVideoPlaybackMap> {
  if (typeof input.slug !== "string" || input.slug.length === 0 || input.slug.length > 200) return {};
  if (!Array.isArray(input.ids) || input.ids.length === 0 || input.ids.length > VIDEO_CAPACITY.slots) return {};
  const ids = new Set(input.ids.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 200));
  if (ids.size !== input.ids.length) return {};
  const signing = signingInput(input.env ?? process.env);
  if (signing === null) return {};
  try {
    return toPlaybackMap(await readPublicMemorialVideos({ client: input.client, slug: input.slug, ...signing, now: input.now, only: ids }));
  } catch {
    console.error("Video: public read unavailable");
    return {};
  }
}
