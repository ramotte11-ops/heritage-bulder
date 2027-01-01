import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { openLame } from "./lame";
import { LoudnessMeter } from "./loudness";
import { checkSongFile, headOfMp3, readMp3Frame } from "./mp3-frames";
import { browserSongTools, envelope, prepareSong, SongPreparationError, type SongPreparationTools } from "./prepare-song";
import { CURRENT_RIGHTS_DECLARATION, RIGHTS_DECLARATION_TEXTS, rightsDeclarationText } from "./rights-declaration";
import { readSongReference, writeSongReference } from "./song-content";
import { SONG_ENCODER_NOTICE_URL, SONG_ENCODER_URL, SONG_MAX_BYTES, SONG_MAX_FRAMES, SONG_MAX_PCM_SAMPLES, SONG_SAMPLE_RATE, songTitleFrom, spokenSongDuration } from "./song-rules";
import { headOfSongSource, songSourceKind } from "./song-source";

const RATE = SONG_SAMPLE_RATE;
/** Le module réellement servi aux familles. */
const LAME = readFileSync(`public${SONG_ENCODER_URL}`);
const createMp3Encoder = () => openLame(new Uint8Array(LAME));

/** Accord synthétique : aucun enregistrement, aucun droit en jeu. */
function chord(seconds: number, level = 0.3): Float32Array {
  return Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => level * (Math.sin((2 * Math.PI * 220 * i) / RATE) + Math.sin((2 * Math.PI * 330 * i) / RATE)) / 2);
}

async function mp3Of(samples: Float32Array, bitrate: 128 | 192 = 128): Promise<Uint8Array> {
  const encoder = await createMp3Encoder();
  encoder.configure({ sampleRate: RATE, channels: 2, bitrate });
  const body = Uint8Array.from(encoder.encode([samples, samples]));
  return Buffer.concat([body, encoder.finalize()]);
}

function wavOf(samples: Float32Array): Uint8Array {
  const bytes = Buffer.alloc(44 + samples.length * 2);
  bytes.write("RIFF", 0, "latin1");
  bytes.writeUInt32LE(36 + samples.length * 2, 4);
  bytes.write("WAVEfmt ", 8, "latin1");
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(RATE, 24);
  bytes.writeUInt32LE(RATE * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36, "latin1");
  bytes.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((sample, i) => bytes.writeInt16LE(Math.round(sample * 32767), 44 + i * 2));
  return bytes;
}

function tools(sound: Float32Array | Float32Array[], over: Partial<SongPreparationTools> = {}): SongPreparationTools {
  const channels = Array.isArray(sound) ? sound : [sound];
  return {
    decode: async () => ({ numberOfChannels: channels.length, length: channels[0].length, getChannelData: (c) => channels[c] }),
    probeSeconds: async () => 60,
    createEncoder: createMp3Encoder,
    ...over,
  };
}

const flac = (size = 64) => new Blob([Buffer.concat([Buffer.from("fLaC"), Buffer.alloc(size)])]);
const refusal = (promise: Promise<unknown>) => promise.then(() => "accepted", (error) => (error instanceof SongPreparationError ? error.reason : error));

describe("la préparation de la chanson", () => {
  it("rend un MP3 128 kbit/s, 44,1 kHz, que le serveur accepte, de la durée réelle", async () => {
    const progress: number[] = [];
    const song = await prepareSong(flac(), { tools: tools(chord(8)), onProgress: (ratio) => progress.push(ratio) });
    const bytes = new Uint8Array(await song.mp3.arrayBuffer());
    expect(song.mp3.type).toBe("audio/mpeg");
    expect(song.truncated).toBe(false);
    const check = checkSongFile(bytes);
    expect(check.ok && Math.abs(check.durationMs - 8000)).toBeLessThan(80);
    expect(check.ok && Math.abs(check.durationMs - song.durationMs)).toBeLessThan(5);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(progress.at(-1)).toBe(1);
  });

  it("garde les trois premières minutes, jamais une de plus", async () => {
    // Un encodeur témoin : seule la longueur confiée à l'encodeur est en jeu ici.
    let fed = 0;
    const createEncoder = async () => ({ configure: vi.fn(), encode: ([left]: Float32Array[]) => { fed += left.length; return new Uint8Array(0); }, finalize: () => new Uint8Array(16) });
    const long = new Float32Array(200 * RATE).fill(0.1).map((v, i) => (i % 2 ? v : -v));
    expect((await prepareSong(flac(), { tools: tools(long, { createEncoder }) })).truncated).toBe(true);
    expect(fed).toBe(SONG_MAX_PCM_SAMPLES);
    expect(SONG_MAX_PCM_SAMPLES / RATE).toBeGreaterThan(179.9);
    expect((SONG_MAX_FRAMES * 1152) / RATE).toBeLessThanOrEqual(180);
    expect(((SONG_MAX_FRAMES * 1152) / RATE) * 16_000).toBeLessThan(SONG_MAX_BYTES);
  });

  it("commence et finit en douceur, sans jamais dépasser le quart d'un morceau bref", () => {
    const shape = envelope(60 * RATE);
    expect(shape(0)).toBe(0);
    expect(shape(30 * RATE)).toBe(1);
    expect(shape(60 * RATE - 1)).toBeCloseTo(0);
    expect(shape(2 * RATE)).toBeLessThan(1);
    expect(envelope(4 * RATE)(2 * RATE)).toBe(1);
  });

  it("ramène une chanson forte et une chanson faible au même niveau discret", async () => {
    const levels: number[] = [];
    const listening = async () => {
      const meter = new LoudnessMeter(2, RATE);
      return { configure: vi.fn(), encode: (samples: Float32Array[]) => { meter.add(samples); return new Uint8Array(0); }, finalize: () => { const { loudness, peak } = meter.result(); levels.push(loudness); expect(peak).toBeLessThanOrEqual(10 ** (-1.5 / 20) + 1e-6); return new Uint8Array(16); } };
    };
    for (const level of [0.95, 0.08]) await prepareSong(flac(), { tools: tools(chord(20, level), { createEncoder: listening }) });
    for (const level of levels) expect(Math.abs(level + 20)).toBeLessThan(1);
  });

  it("garde la voix d'un son à plusieurs voies", async () => {
    const heard: number[] = [];
    const createEncoder = async () => ({ configure: vi.fn(), encode: ([left]: Float32Array[]) => { heard.push(...left.slice(0, 2)); return new Uint8Array(0); }, finalize: () => new Uint8Array(16) });
    const silent = new Float32Array(6 * RATE);
    await prepareSong(flac(), { tools: tools([silent, silent, chord(6)], { createEncoder }) });
    expect(heard.some((sample) => sample !== 0)).toBe(true);
  });

  it("explique chaque refus", async () => {
    const ok = tools(chord(5));
    expect(await refusal(prepareSong(new Blob([]), { tools: ok }))).toBe("empty");
    expect(await refusal(prepareSong({ size: 50_000_001 } as Blob, { tools: ok }))).toBe("too_large");
    expect(await refusal(prepareSong(new Blob(["%PDF-1.7 ceci n'est pas une chanson"]), { tools: ok }))).toBe("not_audio");
    expect(await refusal(prepareSong(new Blob(["\0\0\0 ftypM4P ........"]), { tools: ok }))).toBe("protected");
    expect(await refusal(prepareSong(new Blob([Uint8Array.of(0x30, 0x26, 0xb2, 0x75, 0)]), { tools: ok }))).toBe("unsupported");
    expect(await refusal(prepareSong(flac(), { tools: tools(chord(5), { decode: () => Promise.reject(new Error("codec")) }) }))).toBe("unsupported");
    expect(await refusal(prepareSong(flac(), { tools: tools(chord(5), { probeSeconds: async () => 721 }) }))).toBe("too_long_to_read");
    expect(await refusal(prepareSong(flac(20_000_000), { tools: tools(chord(5), { probeSeconds: async () => null }) }))).toBe("too_long_to_read");
    expect(await refusal(prepareSong(flac(), { tools: tools(chord(2)) }))).toBe("too_short");
    expect(await refusal(prepareSong(flac(), { tools: tools(new Float32Array(5 * RATE)) }))).toBe("silent");
    expect(await refusal(prepareSong(flac(), { tools: tools(chord(5), { createEncoder: () => Promise.reject(new Error("wasm")) }) }))).toBe("failed");
  });

  it("s'arrête dès que la famille renonce", async () => {
    const controller = new AbortController();
    const running = prepareSong(flac(), { tools: tools(chord(10)), signal: controller.signal, onProgress: (ratio) => ratio > 0.5 && controller.abort() });
    await expect(running).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("la lecture des trames", () => {
  it("coupe un MP3 étiqueté avant de le lire, sans son étiquette", async () => {
    const song = await mp3Of(chord(6), 192);
    const id3 = Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 2, 0]), Buffer.alloc(256, 0xff)]);
    const head = headOfMp3(Buffer.concat([id3, song]), 2)!;
    expect(head.truncated).toBe(true);
    expect(readMp3Frame(head.bytes, 0)?.kbps).toBe(192);
    expect((head.bytes.length * 8) / 192_000).toBeCloseTo(2, 1);
    expect(headOfMp3(song, 60)!.truncated).toBe(false);
    expect(headOfMp3(Buffer.alloc(4000, 0x20), 2)).toBeNull();
  });

  it("coupe un WAV en refaisant son en-tête", () => {
    const wav = Buffer.alloc(44 + 300 * 200);
    wavOf(new Float32Array(1)).forEach((byte, i) => (wav[i] = byte));
    wav.writeUInt32LE(100, 24);
    wav.writeUInt32LE(200, 28);
    wav.writeUInt32LE(300 * 200, 40);
    const head = headOfSongSource("wav", wav)!;
    expect(head.truncated).toBe(true);
    expect(head.bytes.length).toBe(44 + 181 * 200);
    expect(Buffer.from(head.bytes).readUInt32LE(40)).toBe(181 * 200);
    expect(Buffer.from(head.bytes).readUInt32LE(4)).toBe(head.bytes.length - 8);
  });

  it("reconnaît un format à ses octets, jamais à son nom", async () => {
    const at = (text: string, offset = 0) => Buffer.concat([Buffer.alloc(offset), Buffer.from(text, "latin1"), Buffer.alloc(16)]);
    expect(songSourceKind(wavOf(new Float32Array(4)))).toBe("wav");
    expect(songSourceKind(at("ID3"))).toBe("mp3");
    expect(songSourceKind(at("ftypM4A ", 4))).toBe("mp4");
    expect(songSourceKind(at("OggS"))).toBe("ogg");
    expect(songSourceKind(at("FORM\0\0\0\0AIFF"))).toBe("aiff");
    expect(songSourceKind(Buffer.from([0xff, 0xf1, 0x50, 0x80]))).toBe("aac");
    expect(songSourceKind(Buffer.from([0xff, 0xfb, 0x90, 0x44]))).toBe("mp3");
    expect(songSourceKind(at("GIF89a"))).toBeNull();
  });
});

describe("le contrôle du fichier par le serveur", () => {
  it("n'accepte que le fichier préparé par HERITAGE, octet pour octet", async () => {
    const song = await mp3Of(chord(5));
    expect(checkSongFile(song)).toMatchObject({ ok: true });
    for (const altered of [
      Buffer.concat([song, Buffer.from("<script>")]),
      Buffer.concat([Buffer.from("ID3"), song]),
      song.subarray(0, song.length - 7),
      Buffer.alloc(0),
      Buffer.alloc(5000),
      await mp3Of(chord(5), 192),
      await mp3Of(chord(1)),
      Buffer.from("<html></html>"),
    ]) expect(checkSongFile(altered)).toEqual({ ok: false, reason: "not_song" });
    expect(checkSongFile(new Uint8Array(SONG_MAX_BYTES + 1))).toEqual({ ok: false, reason: "too_large" });
  });

  it("refuse plus de trois minutes, même sous le poids permis", async () => {
    const song = await mp3Of(chord(4));
    const frame = song.subarray(0, readMp3Frame(song, 0)!.bytes);
    expect(checkSongFile(Buffer.concat(Array(SONG_MAX_FRAMES).fill(frame)))).toMatchObject({ ok: true });
    expect(checkSongFile(Buffer.concat(Array(SONG_MAX_FRAMES + 1).fill(frame)))).toEqual({ ok: false, reason: "not_song" });
  });
});

describe("le niveau sonore", () => {
  it("mesure -3,01 LKFS pour la sinusoïde de référence d'une voie (BS.1770)", () => {
    const meter = new LoudnessMeter(1, 48_000);
    meter.add([Float32Array.from({ length: 5 * 48_000 }, (_, i) => Math.sin((2 * Math.PI * 997 * i) / 48_000))]);
    expect(meter.result().loudness).toBeCloseTo(-3.01, 1);
    expect(meter.result().peak).toBeCloseTo(1, 3);
  });
});

describe("la déclaration", () => {
  it("chaque version publiée garde exactement son texte", () => {
    const digests = Object.fromEntries(Object.entries(RIGHTS_DECLARATION_TEXTS).map(([version, texts]) => [version, createHash("sha256").update(JSON.stringify(texts)).digest("hex")]));
    // Une version déjà acceptée par une famille ne se corrige pas : elle se remplace par une nouvelle.
    expect(digests).toEqual({ "2027-01": "b91a513f26d086bfe91cca050dbf56e60c0ad5ff49bb61cead324ccc5d660831" });
    expect(rightsDeclarationText(CURRENT_RIGHTS_DECLARATION, "fr")).toBe("Je confirme disposer des droits et autorisations nécessaires pour diffuser cette musique dans cet hommage.");
    expect(rightsDeclarationText("toString", "fr")).toBeNull();
  });
});

describe("LAME, logiciel libre servi à part", () => {
  it("est chargé depuis son adresse, et une panne se dit simplement", async () => {
    const fetched = vi.fn(async (url: string) => new Response(url === SONG_ENCODER_URL ? new Uint8Array(LAME) : null));
    vi.stubGlobal("fetch", fetched);
    try {
      const encoder = await browserSongTools().createEncoder();
      encoder.configure({ sampleRate: RATE, channels: 2, bitrate: 128 });
      const sound = chord(4);
      const mp3 = Buffer.concat([Uint8Array.from(encoder.encode([sound, sound])), encoder.finalize()]);
      expect(checkSongFile(mp3)).toMatchObject({ ok: true });
      expect(fetched.mock.calls).toEqual([[SONG_ENCODER_URL]]);
      vi.stubGlobal("fetch", async () => new Response(null, { status: 503 }));
      const { createEncoder: unavailable } = browserSongTools();
      expect(await refusal(prepareSong(flac(), { tools: tools(chord(5), { createEncoder: unavailable }) }))).toBe("failed");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("garde à côté de lui sa notice, sa licence et les sources exactes", () => {
    const sha = (name: string) => createHash("sha256").update(readFileSync(`public/lame/${name}`)).digest("hex");
    // Le module sort de cette archive, à l'octet près : scripts/audio/lame/build.sh.
    expect(sha("lame-3.100-source.tar.gz")).toBe("33a7b53a17f32092d498bf57907b10fb131ffc16d2712c269b5e194b8b621c6f");
    expect(createHash("sha256").update(LAME).digest("hex")).toBe("7ab4c8b78dbed85ae38c1ddaa9e61cb88ac53773595334d2486afaec20ad45eb");
    const notice = readFileSync(`public${SONG_ENCODER_NOTICE_URL}`, "utf8");
    for (const name of ["COPYING.txt", "NOTICES.txt", "lame-3.100-source.tar.gz"]) expect(notice).toContain(`/lame/${name}`);
    expect(readFileSync("public/lame/COPYING.txt", "utf8")).toContain("GNU LIBRARY GENERAL PUBLIC LICENSE");
    expect(readFileSync("public/lame/NOTICES.txt", "utf8")).toContain("Copyright (c) 2000-2017 Robert Hegemann");
  });
});

describe("la référence et ses mots", () => {
  const id = "0b9f3a52-1f3f-4a2e-9a3d-3f1d3f0f8c11";
  it("ne garde dans le brouillon que l'identifiant, et s'efface entièrement", () => {
    const content = writeSongReference({ hero: { a: 1 } } as never, id);
    expect(content).toEqual({ hero: { a: 1 }, music: { trackId: id } });
    expect(readSongReference(content)).toEqual({ trackId: id });
    expect(writeSongReference(content, null)).toEqual({ hero: { a: 1 } });
    for (const music of [null, "x", [], {}, { trackId: "../x" }]) expect(readSongReference({ music } as never)).toBeNull();
  });

  it("tire un titre lisible du nom du fichier", () => {
    expect(songTitleFrom("Notre_chanson  préférée.mp3")).toBe("Notre chanson préférée");
    expect(songTitleFrom("\u202Eevil\u0000.wav")).toBe("evil");
    expect(songTitleFrom(".mp3")).toBeNull();
    expect(songTitleFrom("a".repeat(300))).toHaveLength(120);
    expect(songTitleFrom(4)).toBeNull();
  });

  it("dit la durée simplement", () => {
    expect([180_000, 164_700, 42_000, 179_980].map(spokenSongDuration)).toEqual(["3 min", "2 min 45 s", "42 s", "3 min"]);
  });

  it("la base et l'application appliquent les mêmes limites", () => {
    const sql = readFileSync("supabase/migrations/20270101090000_chef07_music.sql", "utf8");
    expect(sql).toContain(`between 1 and ${SONG_MAX_BYTES}`);
    expect(sql).toContain("between 1000 and 180000");
  });
});
