import { openLame, type SongEncoder } from "./lame";
import { LoudnessMeter } from "./loudness";
import {
  SONG_BITRATE_KBPS,
  SONG_ENCODER_URL,
  SONG_FADE_IN_SECONDS,
  SONG_FADE_OUT_SECONDS,
  SONG_IMPORT_MAX_BYTES,
  SONG_IMPORT_MAX_SECONDS,
  SONG_MAX_BOOST_DB,
  SONG_MAX_PCM_SAMPLES,
  SONG_MIN_SECONDS,
  SONG_PEAK_LIMIT_DB,
  SONG_SAMPLE_RATE,
  SONG_TARGET_LUFS,
} from "./song-rules";
import { headOfSongSource, songSourceKind } from "./song-source";

/**
 * 07-MUSIQUE — la chanson choisie, préparée dans le navigateur de la famille.
 *
 * Le fichier d'origine ne quitte JAMAIS l'appareil : il y est lu, coupé à
 * trois minutes, ramené au niveau discret de HERITAGE, adouci à l'entrée et à
 * la fin, puis enregistré en MP3 stéréo 44,1 kHz à 128 kbit/s. Seul ce
 * résultat (2,9 Mo au plus) est envoyé, une fois la chanson écoutée et la
 * déclaration confirmée. Aucun serveur de traitement, aucun service payant.
 */

export type SongPreparationFailure =
  | "empty"
  | "too_large"
  | "not_audio"
  | "protected"
  | "unsupported"
  | "too_long_to_read"
  | "too_short"
  | "silent"
  | "failed";

export class SongPreparationError extends Error {
  constructor(readonly reason: SongPreparationFailure) {
    super(`Song preparation refused: ${reason}`);
    this.name = "SongPreparationError";
  }
}

export interface PreparedSong {
  mp3: Blob;
  /** Durée réelle du fichier préparé. */
  durationMs: number;
  /** Le morceau dépassait trois minutes : seules les premières sont gardées. */
  truncated: boolean;
}

export interface SongPreparationTools {
  /** Son décodé à 44,1 kHz. Rejette si le navigateur ne sait pas lire ce format. */
  decode(bytes: ArrayBuffer): Promise<{ numberOfChannels: number; length: number; getChannelData(channel: number): Float32Array }>;
  /** Durée annoncée par le fichier, en secondes ; `null` si elle est inconnue. */
  probeSeconds(file: Blob): Promise<number | null>;
  createEncoder(): Promise<SongEncoder>;
}

/** Un format lu en entier, dont la durée est inconnue, reste léger. */
const UNKNOWN_LENGTH_MAX_BYTES = 20_000_000;
const SLICE = SONG_SAMPLE_RATE / 2;

export async function prepareSong(
  file: Blob,
  options: { onProgress?: (ratio: number) => void; signal?: AbortSignal; tools?: SongPreparationTools } = {},
): Promise<PreparedSong> {
  const { onProgress = () => {}, signal, tools = browserSongTools() } = options;
  try {
    return await prepare(file, onProgress, signal, tools);
  } catch (error) {
    if (error instanceof SongPreparationError || signal?.aborted) throw error;
    throw new SongPreparationError("failed");
  }
}

async function prepare(file: Blob, onProgress: (ratio: number) => void, signal: AbortSignal | undefined, tools: SongPreparationTools): Promise<PreparedSong> {
  if (file.size === 0) throw new SongPreparationError("empty");
  if (file.size > SONG_IMPORT_MAX_BYTES) throw new SongPreparationError("too_large");
  const kind = songSourceKind(new Uint8Array(await file.slice(0, 64).arrayBuffer()));
  if (kind === null) throw new SongPreparationError("not_audio");
  if (kind === "protected" || kind === "unsupported") throw new SongPreparationError(kind);
  signal?.throwIfAborted();

  let source = new Uint8Array(await file.arrayBuffer());
  let truncated = false;
  const head = headOfSongSource(kind, source);
  if (head !== null) {
    ({ bytes: source, truncated } = head as { bytes: Uint8Array<ArrayBuffer>; truncated: boolean });
  } else {
    const seconds = await tools.probeSeconds(file);
    if (seconds === null ? file.size > UNKNOWN_LENGTH_MAX_BYTES : seconds > SONG_IMPORT_MAX_SECONDS) throw new SongPreparationError("too_long_to_read");
  }
  signal?.throwIfAborted();
  onProgress(0.05);

  const exact = source.byteLength === source.buffer.byteLength ? source.buffer : source.slice().buffer;
  const sound = await tools.decode(exact).catch(() => {
    throw new SongPreparationError("unsupported");
  });
  signal?.throwIfAborted();
  if (sound.length < SONG_MIN_SECONDS * SONG_SAMPLE_RATE) throw new SongPreparationError("too_short");
  const length = Math.min(sound.length, SONG_MAX_PCM_SAMPLES);
  // Un morceau de trois minutes « juste » ne s'annonce pas raccourci pour une fraction de seconde.
  truncated = truncated || sound.length > SONG_MAX_PCM_SAMPLES + SONG_SAMPLE_RATE / 4;
  const read = stereoReader(sound);
  onProgress(0.2);

  const meter = new LoudnessMeter(2, SONG_SAMPLE_RATE);
  for (let at = 0; at < length; at += SLICE) {
    meter.add(read(at, Math.min(at + SLICE, length)));
    onProgress(0.2 + 0.2 * (at / length));
    await breathe(signal);
  }
  const gain = gainFor(meter.result());

  const encoder = await tools.createEncoder();
  encoder.configure({ sampleRate: SONG_SAMPLE_RATE, channels: 2, bitrate: SONG_BITRATE_KBPS });
  const shape = envelope(length);
  const parts: Uint8Array<ArrayBuffer>[] = [];
  for (let at = 0; at < length; at += SLICE) {
    const slice = read(at, Math.min(at + SLICE, length)).map((channel) => channel.map((sample, i) => sample * gain * shape(at + i)));
    // Le tampon rendu appartient à l'encodeur : il est copié aussitôt.
    parts.push(new Uint8Array(encoder.encode(slice)));
    onProgress(0.4 + 0.58 * (at / length));
    await breathe(signal);
  }
  parts.push(new Uint8Array(encoder.finalize()));
  onProgress(1);

  const mp3 = new Blob(parts, { type: "audio/mpeg" });
  return { mp3, durationMs: Math.round((mp3.size * 8) / SONG_BITRATE_KBPS), truncated };
}

/** Mono dupliqué ; au-delà de deux voies, le centre (la voix) est gardé de chaque côté. */
function stereoReader(sound: Awaited<ReturnType<SongPreparationTools["decode"]>>): (from: number, to: number) => Float32Array[] {
  const left = sound.getChannelData(0);
  const right = sound.numberOfChannels > 1 ? sound.getChannelData(1) : left;
  const center = sound.numberOfChannels > 2 ? sound.getChannelData(2) : null;
  return (from, to) => [left, right].map((channel) => {
    const part = channel.subarray(from, to);
    return center === null ? part : part.map((sample, i) => sample + Math.SQRT1_2 * center[from + i]);
  });
}

function gainFor({ loudness, peak }: { loudness: number; peak: number }): number {
  if (!Number.isFinite(loudness) || peak === 0) throw new SongPreparationError("silent");
  const wanted = Math.min(SONG_TARGET_LUFS - loudness, SONG_MAX_BOOST_DB, SONG_PEAK_LIMIT_DB - 20 * Math.log10(peak));
  return 10 ** (wanted / 20);
}

/** Entrée et fin en douceur ; plus courtes sur un morceau bref, jamais plus du quart. */
export function envelope(length: number): (index: number) => number {
  const quarter = length / 4;
  const fadeIn = Math.min(SONG_FADE_IN_SECONDS * SONG_SAMPLE_RATE, quarter);
  const fadeOut = Math.min(SONG_FADE_OUT_SECONDS * SONG_SAMPLE_RATE, quarter);
  const rise = (ratio: number) => Math.sin((Math.PI / 2) * ratio) ** 2;
  return (index) => {
    if (index < fadeIn) return rise(index / fadeIn);
    const left = length - 1 - index;
    return left < fadeOut ? rise(left / fadeOut) : 1;
  };
}

/** Rend la main à la page entre deux tranches : l'écran reste vivant, même dans un onglet caché. */
function breathe(signal: AbortSignal | undefined): Promise<void> {
  signal?.throwIfAborted();
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

type LegacyWindow = typeof globalThis & { webkitOfflineAudioContext?: typeof OfflineAudioContext };

export function browserSongTools(): SongPreparationTools {
  return {
    decode(bytes) {
      const Context = globalThis.OfflineAudioContext ?? (globalThis as LegacyWindow).webkitOfflineAudioContext;
      const context = new Context(2, 1, SONG_SAMPLE_RATE);
      // La forme à rappels est comprise par tous les Safari ; les autres rendent aussi une promesse.
      return new Promise((resolve, reject) => {
        context.decodeAudioData(bytes, resolve, reject)?.then?.(resolve, reject);
      });
    },
    probeSeconds(file) {
      return new Promise((resolve) => {
        const url = URL.createObjectURL(file);
        const audio = new Audio();
        const done = (seconds: number | null) => {
          clearTimeout(timer);
          audio.onloadedmetadata = audio.onerror = null;
          audio.removeAttribute("src");
          URL.revokeObjectURL(url);
          resolve(seconds);
        };
        const timer = setTimeout(() => done(null), 8_000);
        audio.preload = "metadata";
        audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) ? audio.duration : null);
        audio.onerror = () => done(null);
        audio.src = url;
      });
    },
    async createEncoder() {
      const lame = await fetch(SONG_ENCODER_URL);
      if (!lame.ok) throw new Error("Song encoder unavailable");
      return openLame(await lame.arrayBuffer());
    },
  };
}
