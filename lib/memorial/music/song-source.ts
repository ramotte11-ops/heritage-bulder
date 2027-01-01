import { headOfMp3 } from "./mp3-frames";
import { SONG_MAX_SECONDS } from "./song-rules";

/**
 * 07-MUSIQUE — ce que contient vraiment le fichier choisi, d'après ses
 * premiers octets : jamais d'après son nom ni le type annoncé.
 */
export type SongSourceKind = "mp3" | "wav" | "mp4" | "flac" | "ogg" | "aac" | "aiff" | "caf" | "webm";

const ascii = (bytes: Uint8Array, at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length));

/** `protected` : achat verrouillé (M4P) ; `null` : ce n'est pas un fichier audio connu. */
export function songSourceKind(bytes: Uint8Array): SongSourceKind | "protected" | "unsupported" | null {
  const head = ascii(bytes, 0, 4);
  if (ascii(bytes, 0, 3) === "ID3") return "mp3";
  if (head === "RIFF" && ascii(bytes, 8, 4) === "WAVE") return "wav";
  if (head === "fLaC") return "flac";
  if (head === "OggS") return "ogg";
  if (head === "caff") return "caf";
  if (head === "FORM" && /^AIF[FC]$/.test(ascii(bytes, 8, 4))) return "aiff";
  if (ascii(bytes, 4, 4) === "ftyp") return /^M4P/.test(ascii(bytes, 8, 4)) ? "protected" : "mp4";
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return "webm";
  // Windows Media (ASF), RealAudio, AMR, Monkey's Audio, MIDI : aucun navigateur ne les lit.
  if ((bytes[0] === 0x30 && bytes[1] === 0x26 && bytes[2] === 0xb2 && bytes[3] === 0x75) || /^(?:\.ra\xfd|\.RMF|#!AM|MAC |MThd)$/.test(head)) return "unsupported";
  if (bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0) return "aac";
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return "mp3";
  return null;
}

/** Les premières minutes d'un WAV PCM : en-tête refait, reste du fichier laissé de côté. */
function headOfWav(bytes: Uint8Array, seconds: number): { bytes: Uint8Array; truncated: boolean } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let bytesPerSecond = 0;
  let blockAlign = 0;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const id = ascii(bytes, at, 4);
    const size = view.getUint32(at + 4, true);
    if (id === "fmt " && at + 24 <= bytes.length) {
      bytesPerSecond = view.getUint32(at + 16, true);
      blockAlign = view.getUint16(at + 20, true);
    }
    if (id === "data") {
      if (bytesPerSecond === 0 || blockAlign === 0) return null;
      const present = Math.min(size, bytes.length - at - 8);
      const wanted = Math.floor((bytesPerSecond * seconds) / blockAlign) * blockAlign;
      if (present <= wanted) return { bytes, truncated: false };
      const cut = bytes.slice(0, at + 8 + wanted);
      const header = new DataView(cut.buffer);
      header.setUint32(4, cut.length - 8, true);
      header.setUint32(at + 4, wanted, true);
      return { bytes: cut, truncated: true };
    }
    at += 8 + size + (size % 2);
  }
  return null;
}

/**
 * MP3 et WAV : coupés AVANT d'être lus, quelle que soit leur durée, pour ne
 * jamais remplir la mémoire d'un téléphone. Une seconde de marge : la coupe
 * exacte se fait sur le son lui-même. `null` : ce format se lit en entier.
 */
export function headOfSongSource(kind: SongSourceKind, bytes: Uint8Array): { bytes: Uint8Array; truncated: boolean } | null {
  if (kind === "mp3") return headOfMp3(bytes, SONG_MAX_SECONDS + 1);
  if (kind === "wav") return headOfWav(bytes, SONG_MAX_SECONDS + 1);
  return null;
}
