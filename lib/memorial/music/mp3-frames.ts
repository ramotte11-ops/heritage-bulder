import { SONG_BITRATE_KBPS, SONG_MAX_BYTES, SONG_MAX_FRAMES, SONG_MIN_SECONDS, SONG_SAMPLE_RATE } from "./song-rules";

/**
 * 07-MUSIQUE — lecture des trames MP3 (MPEG audio, couche III), sans décoder
 * le son. Deux usages : couper le début d'un MP3 choisi par la famille avant
 * de le lire (navigateur), et prouver que le fichier reçu est exactement celui
 * que HERITAGE prépare, et rien d'autre (serveur).
 */

interface Mp3Frame {
  bytes: number;
  samples: number;
  sampleRate: number;
  kbps: number;
  mpeg1: boolean;
}

const MPEG1_KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MPEG2_KBPS = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const MPEG1_RATES = [44_100, 48_000, 32_000];

/** L'en-tête de trame à cette position, ou `null`. */
export function readMp3Frame(bytes: Uint8Array, at: number): Mp3Frame | null {
  if (at + 4 > bytes.length || bytes[at] !== 0xff || (bytes[at + 1] & 0xe0) !== 0xe0) return null;
  const version = (bytes[at + 1] >> 3) & 3; // 3 : MPEG-1, 2 : MPEG-2, 0 : MPEG-2.5
  const layer = (bytes[at + 1] >> 1) & 3; // 1 : couche III
  const rateIndex = (bytes[at + 2] >> 2) & 3;
  if (version === 1 || layer !== 1 || rateIndex === 3) return null;
  const mpeg1 = version === 3;
  const kbps = (mpeg1 ? MPEG1_KBPS : MPEG2_KBPS)[bytes[at + 2] >> 4];
  if (!kbps) return null; // débit libre ou interdit
  const sampleRate = MPEG1_RATES[rateIndex] / (mpeg1 ? 1 : version === 2 ? 2 : 4);
  const samples = mpeg1 ? 1_152 : 576;
  const padding = (bytes[at + 2] >> 1) & 1;
  return { bytes: Math.floor((samples / 8 * kbps * 1000) / sampleRate) + padding, samples, sampleRate, kbps, mpeg1 };
}

/** Fin d'une étiquette ID3v2 placée au début du fichier (0 s'il n'y en a pas). */
function afterId3(bytes: Uint8Array): number {
  if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return 0;
  const size = (bytes[6] & 0x7f) * 2 ** 21 + (bytes[7] & 0x7f) * 2 ** 14 + (bytes[8] & 0x7f) * 2 ** 7 + (bytes[9] & 0x7f);
  return 10 + size + ((bytes[5] & 0x10) !== 0 ? 10 : 0);
}

/** Première trame suivie d'une autre du même genre : un simple hasard d'octets ne suffit pas. */
function firstFrameAt(bytes: Uint8Array): number | null {
  const from = afterId3(bytes);
  const until = Math.min(bytes.length - 4, from + 65_536);
  for (let at = from; at < until; at += 1) {
    const frame = readMp3Frame(bytes, at);
    if (frame === null) continue;
    const next = readMp3Frame(bytes, at + frame.bytes);
    if (next !== null && next.sampleRate === frame.sampleRate && next.mpeg1 === frame.mpeg1) return at;
  }
  return null;
}

function isInfoFrame(bytes: Uint8Array, at: number, frame: Mp3Frame): boolean {
  const text = String.fromCharCode(...bytes.subarray(at + 4, at + Math.min(frame.bytes, 48)));
  return /Xing|Info|VBRI/.test(text);
}

/**
 * Les `seconds` premières secondes d'un MP3, sans étiquette ni sommaire (le
 * sommaire annoncerait la durée entière). `null` : ce n'est pas un MP3 suivi.
 */
export function headOfMp3(bytes: Uint8Array, seconds: number): { bytes: Uint8Array; truncated: boolean } | null {
  let start = firstFrameAt(bytes);
  if (start === null) return null;
  const first = readMp3Frame(bytes, start)!;
  if (isInfoFrame(bytes, start, first)) start += first.bytes;
  let at = start;
  let elapsed = 0;
  while (elapsed < seconds) {
    const frame = readMp3Frame(bytes, at);
    if (frame === null || at + frame.bytes > bytes.length) return { bytes: bytes.subarray(start, elapsed === 0 ? bytes.length : at), truncated: false };
    elapsed += frame.samples / frame.sampleRate;
    at += frame.bytes;
  }
  return { bytes: bytes.subarray(start, at), truncated: readMp3Frame(bytes, at) !== null };
}

export type SongFileCheck = { ok: true; durationMs: number } | { ok: false; reason: "too_large" | "not_song" };

/**
 * Contrôle SERVEUR du fichier reçu : uniquement des trames MPEG-1 couche III,
 * 44,1 kHz, 128 kbit/s, l'une après l'autre du premier au dernier octet, trois
 * minutes au plus. Ni étiquette, ni image, ni octet étranger.
 */
export function checkSongFile(bytes: Uint8Array): SongFileCheck {
  if (bytes.length > SONG_MAX_BYTES) return { ok: false, reason: "too_large" };
  let at = 0;
  let frames = 0;
  while (at < bytes.length) {
    const frame = readMp3Frame(bytes, at);
    if (frame === null || !frame.mpeg1 || frame.sampleRate !== SONG_SAMPLE_RATE || frame.kbps !== SONG_BITRATE_KBPS) return { ok: false, reason: "not_song" };
    at += frame.bytes;
    frames += 1;
  }
  const durationMs = Math.round((frames * 1_152_000) / SONG_SAMPLE_RATE);
  if (at !== bytes.length || frames > SONG_MAX_FRAMES) return { ok: false, reason: "not_song" };
  // La durée minimale du navigateur, à l'arrondi des trames près.
  return durationMs < SONG_MIN_SECONDS * 1000 ? { ok: false, reason: "not_song" } : { ok: true, durationMs };
}
