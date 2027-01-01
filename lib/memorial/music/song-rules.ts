/**
 * 07-MUSIQUE — « La chanson de sa vie » : les règles, une seule fois.
 *
 * Lues par le navigateur (préparation), par le serveur (contrôle du fichier
 * reçu) et, pour le poids et la durée, répétées par la base
 * (supabase/migrations/20270101090000_chef07_music.sql ; song-audio.test.ts
 * vérifie qu'elles sont identiques).
 */

/** Durée conservée au plus ; un morceau plus long garde ses trois premières minutes. */
export const SONG_MAX_SECONDS = 180;
/** En dessous, il n'y a rien à écouter ni à répéter en douceur. */
export const SONG_MIN_SECONDS = 3;

export const SONG_SAMPLE_RATE = 44_100;
/** Débit constant : poids exactement prévisible, lu par tous les navigateurs. */
export const SONG_BITRATE_KBPS = 128;

const MP3_SAMPLES_PER_FRAME = 1_152;
/** 6 890 trames de 1 152 échantillons = 179,98 s : jamais plus de trois minutes. */
export const SONG_MAX_FRAMES = Math.floor((SONG_MAX_SECONDS * SONG_SAMPLE_RATE) / MP3_SAMPLES_PER_FRAME);
/** L'encodeur ajoute au plus deux trames (amorce et fin) au son qu'on lui donne. */
export const SONG_MAX_PCM_SAMPLES = (SONG_MAX_FRAMES - 2) * MP3_SAMPLES_PER_FRAME;
/** Trois minutes à 128 kbit/s font 2,88 Mo. */
export const SONG_MAX_BYTES = 2_900_000;

/** Fichier que la famille choisit : une chanson, même en WAV, reste en dessous. */
export const SONG_IMPORT_MAX_BYTES = 50_000_000;
/**
 * Un fichier compressé qu'on ne sait pas couper avant de le lire (M4A, FLAC,
 * OGG…) est lu en entier dans la mémoire du téléphone : au-delà de douze
 * minutes, il est refusé avec une explication plutôt que de fermer la page.
 */
export const SONG_IMPORT_MAX_SECONDS = 720;

/**
 * Niveau sonore d'accompagnement, volontairement plus doux que celui des
 * services d'écoute (environ -14 LUFS). Il est inscrit dans le fichier : sur
 * iPhone, une page ne peut pas régler le volume d'un son.
 */
export const SONG_TARGET_LUFS = -20;
export const SONG_PEAK_LIMIT_DB = -1.5;
export const SONG_MAX_BOOST_DB = 15;

/** Entrée et fin en douceur ; bout à bout, elles adoucissent aussi la reprise en boucle. */
export const SONG_FADE_IN_SECONDS = 2.5;
export const SONG_FADE_OUT_SECONDS = 4;

/** LAME, servi à part avec ses sources et sa licence (public/lame, scripts/audio/lame). */
export const SONG_ENCODER_URL = "/lame/lame-3.100.wasm";
export const SONG_ENCODER_NOTICE_URL = "/lame/LISEZ-MOI.txt";

export const SONG_TITLE_MAX_LENGTH = 120;

const TRACK_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function isSongId(value: unknown): value is string {
  return typeof value === "string" && TRACK_ID.test(value);
}

/** Le nom du fichier, lisible par la famille : sans extension ni caractère de contrôle. */
export function songTitleFrom(fileName: unknown): string | null {
  if (typeof fileName !== "string") return null;
  const plain = fileName
    .normalize("NFC")
    .replace(/\.[A-Za-z0-9]{1,5}$/, "")
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/gu, "")
    .replace(/[_\s]+/g, " ")
    .trim();
  const title = Array.from(plain).slice(0, SONG_TITLE_MAX_LENGTH).join("").trim();
  return title === "" ? null : title;
}

/** « 3 min », « 2 min 45 s » — lu tel quel dans les trois langues. */
export function spokenSongDuration(milliseconds: number): string {
  const whole = Math.max(0, Math.round(milliseconds / 1000));
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  if (minutes === 0) return `${rest} s`;
  return rest === 0 ? `${minutes} min` : `${minutes} min ${String(rest).padStart(2, "0")} s`;
}
