/**
 * 07-MUSIQUE — la musique des hommages, vue par l'administration. Fonctions
 * pures : la base décide de tout (admin_music_read_v1, admin_music_moderate_v1).
 */
export const MUSIC_PAGE_SIZE = 20;
export const MUSIC_INTERVENTIONS = ["suspend", "resume", "withdraw", "close_reports"] as const;
export type MusicIntervention = (typeof MUSIC_INTERVENTIONS)[number];
export const MUSIC_NOTE_MAX = 500;

export interface AdminMusicTrack {
  id: string;
  title: string | null;
  status: "ready" | "retired" | "deleted";
  durationMs: number;
  sizeBytes: number;
  sha256: string;
  createdAt: string;
  withdrawnAt: string | null;
  fileDeletedAt: string | null;
  declaration: { authUserId: string; declaredAt: string; textVersion: string; language: string } | null;
}

export interface AdminMusicItem {
  memorialId: string;
  slug: string | null;
  ownerId: string;
  accessLevel: "avis" | "complet";
  name: string | null;
  visible: boolean;
  suspendedAt: string | null;
  openReports: number;
  /** Adresses de lecture publiques délivrées, jour et mois en UTC. */
  listensToday: number;
  listensThisMonth: number;
  publishedMusicId: string | null;
  draftMusicId: string | null;
  tracks: AdminMusicTrack[];
  reports: { id: string; musicId: string | null; reason: "rights" | "inappropriate" | "other"; message: string | null; contact: string | null; createdAt: string; closedAt: string | null }[];
  interventions: { action: string; at: string; adminAuthUserId: string; musicId: string | null; note: string | null }[];
}

/** Le total du mois pour le site, les seuils d'attention et les plafonds (memorial_music_limits). */
export interface MusicListens { month: number; monthlyWatch: number; monthlyMax: number; dailyWatch: number; dailyMax: number }

export interface AdminMusicPage { total: number; items: AdminMusicItem[]; listens: MusicListens; page: number; pageCount: number }

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const isMusicUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

/** Un identifiant d'hommage, une adresse publique complète, ou la fin de celle-ci. */
export function musicSearchFrom(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim().slice(0, 300);
  return text === "" ? null : (/\/hommage\/([^/?#\s]+)/.exec(text)?.[1] ?? text);
}

export function musicPageNumber(value: unknown): number {
  const page = typeof value === "string" && /^\d{1,6}$/.test(value) ? Number(value) : 1;
  return Math.max(1, page);
}

export const listensCount = (count: number): string => `${count.toLocaleString("fr-FR")} écoute${count > 1 ? "s" : ""}`;

/** Ce que le public entend réellement, en clair. */
export function hearing(item: AdminMusicItem, listens: MusicListens): { label: string; heard: boolean } {
  const published = item.tracks.find(({ id }) => id === item.publishedMusicId);
  if (item.suspendedAt !== null) return { label: "Musique suspendue", heard: false };
  if (item.publishedMusicId === null) return { label: "Préparée, non publiée", heard: false };
  if (published === undefined || published.status !== "ready") return { label: "Musique retirée", heard: false };
  if (!item.visible || item.accessLevel !== "complet") return { label: "Hommage hors ligne", heard: false };
  if (listens.month >= listens.monthlyMax) return { label: "Au silence : plafond du mois atteint pour le site", heard: false };
  if (item.listensToday >= listens.dailyMax) return { label: "Au silence jusqu’à demain : plafond du jour atteint", heard: false };
  return { label: "Diffusée", heard: true };
}

export type MusicInterventionOutcome = "done" | "unchanged" | "not_found" | "denied" | "failed";
