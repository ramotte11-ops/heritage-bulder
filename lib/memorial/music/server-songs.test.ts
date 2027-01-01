import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SupabaseMediaObjectStore } from "@/lib/adapters/supabase/media-object-store";
import type { MemorialContent } from "@/types/memorial";
import { openLame } from "./lame";
import { cleanSongs, readPublicationSong, readPublicSong, saveSong, signPublicSong } from "./server-songs";
import { SONG_ENCODER_URL, SONG_SAMPLE_RATE } from "./song-rules";

const SONG = "0b8f3c1e-5a4d-4c2b-9e7f-112233445566";
const PATH = `m/${SONG}/song.mp3`;
let mp3: Uint8Array;

beforeAll(async () => {
  const encoder = await openLame(new Uint8Array(readFileSync(`public${SONG_ENCODER_URL}`)));
  encoder.configure({ sampleRate: SONG_SAMPLE_RATE, channels: 2, bitrate: 128 });
  const tone = Float32Array.from({ length: SONG_SAMPLE_RATE * 4 }, (_, i) => 0.2 * Math.sin(i / 20));
  mp3 = Buffer.concat([Uint8Array.from(encoder.encode([tone, tone])), encoder.finalize()]);
});

/** Un Supabase qui note l'ordre des appels. */
function fake(answers: Record<string, unknown[] | unknown>, storage: Record<string, unknown> = {}) {
  const calls: [string, unknown][] = [];
  const next = (name: string, args: unknown) => {
    calls.push([name, args]);
    const answer = answers[name];
    const value = Array.isArray(answer) && answer.length > 0 && typeof answer[0] === "object" && answer[0] !== null && ("data" in answer[0] || "error" in answer[0]) ? answer.shift() : answer;
    return Promise.resolve({ data: null, error: null, ...(value as object) });
  };
  const bucket = {
    upload: vi.fn((path: string, body: unknown, options: unknown) => next("upload", { path, options, size: (body as Uint8Array).length })),
    createSignedUrl: vi.fn((path: string, ttl: number) => next("sign", { path, ttl })),
    remove: vi.fn((paths: string[]) => next("remove", paths)),
    list: vi.fn(() => next("list", null)),
    ...storage,
  };
  const client = { rpc: vi.fn(next), storage: { from: vi.fn(() => bucket) } } as unknown as SupabaseClient;
  return { client, calls, names: () => calls.map(([name]) => name) };
}

const input = () => ({ memorialId: "m", ownerId: "o", authUserId: "auth", bytes: mp3, fileName: "Notre chanson.mp3", declaration: "2027-01" as const, language: "fr" as const });
beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });

describe("enregistrer la chanson", () => {
  it("contrôle, réserve, range, puis déclare : dans cet ordre", async () => {
    const { client, calls, names } = fake({
      begin_memorial_music_v1: { data: { outcome: "reserved", id: SONG, storagePath: PATH } }, complete_memorial_music_v1: { data: true },
    });
    await expect(saveSong(client, input())).resolves.toMatchObject({ status: "saved", id: SONG, title: "Notre chanson" });
    expect(names()).toEqual(["begin_memorial_music_v1", "upload", "complete_memorial_music_v1"]);
    expect(calls[0][1]).toMatchObject({ p_memorial_id: "m", p_owner_id: "o", p_size_bytes: mp3.length, p_sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(calls[1][1]).toMatchObject({ path: PATH, options: { contentType: "audio/mpeg", cacheControl: "300", upsert: false } });
    expect(calls[2][1]).toEqual({ p_music_id: SONG, p_memorial_id: "m", p_owner_id: "o", p_auth_user_id: "auth", p_text_version: "2027-01", p_language: "fr" });
  });

  it("refuse un faux MP3 avant tout appel ; un refus de la base ne range rien", async () => {
    const forged = fake({});
    await expect(saveSong(forged.client, { ...input(), bytes: Buffer.from("<html>pas une chanson</html>") })).resolves.toEqual({ status: "refused", reason: "not_song" });
    expect(forged.names()).toEqual([]);
    for (const outcome of ["withdrawn", "too_many"]) {
      const { client, names } = fake({ begin_memorial_music_v1: { data: { outcome } } });
      await expect(saveSong(client, input())).resolves.toEqual({ status: "refused", reason: outcome });
      expect(names()).toEqual(["begin_memorial_music_v1"]);
    }
  });

  it("un fichier non rangé n'est jamais déclaré", async () => {
    const { client, names } = fake({ begin_memorial_music_v1: { data: { outcome: "reserved", id: SONG, storagePath: PATH } }, upload: { error: new Error("storage") } });
    await expect(saveSong(client, input())).rejects.toThrow("storage");
    expect(names()).not.toContain("complete_memorial_music_v1");
  });
});

describe("la chanson à publier", () => {
  const scope = (draft: object) => ({ memorialId: "m", ownerId: "o", draft: draft as MemorialContent });
  const state = (over: object, suspended = false) => ({ read_memorial_music_v1: { data: { suspended, publishedId: null, draft: { id: SONG, title: null, durationMs: 1, storagePath: PATH, available: true, withdrawn: false, ...over } } } });

  it("n'ouvre aucun accès sans chanson", async () => {
    const open = vi.fn();
    await expect(readPublicationSong(open, scope({}))).resolves.toEqual({ id: null, suspended: false });
    expect(open).not.toHaveBeenCalled();
  });

  it("présente, retirée, effacée, suspendue ; une panne se dit", async () => {
    const read = (over: object, suspended?: boolean) => readPublicationSong(() => fake(state(over, suspended)).client, scope({ music: { trackId: SONG } }));
    await expect(read({})).resolves.toEqual({ id: SONG, suspended: false });
    await expect(read({ withdrawn: true })).resolves.toEqual({ id: null, suspended: false });
    await expect(read({ available: false })).resolves.toEqual({ id: null, suspended: false });
    await expect(read({}, true)).resolves.toEqual({ id: SONG, suspended: true });
    await expect(readPublicationSong(() => fake({ read_memorial_music_v1: { error: new Error("down") } }).client, scope({ music: { trackId: SONG } }))).rejects.toThrow("down");
  });
});

describe("la lecture publique", () => {
  const row = { music_id: SONG, storage_path: PATH, duration_ms: 1 };

  it("une panne de lecture laisse l'hommage s'ouvrir en silence", async () => {
    await expect(readPublicSong(fake({ read_public_memorial_music_v1: { error: { code: "PGRST202" } } }).client, "slug")).resolves.toBeNull();
    await expect(readPublicSong(fake({ read_public_memorial_music_v1: { data: [] } }).client, "slug")).resolves.toBeNull();
  });

  it("aucune adresse sans droit, et aucune si le droit tombe pendant la signature", async () => {
    const none = fake({ issue_public_memorial_music_v1: { data: [] } });
    await expect(signPublicSong(none.client, "slug")).resolves.toBeNull();
    expect(none.names()).toEqual(["issue_public_memorial_music_v1"]);
    const shared = { sign: { data: { signedUrl: "https://signed" } }, read_public_media_term_v1: { data: [{ complete_until: null }] } };
    const heard = fake({ ...shared, issue_public_memorial_music_v1: { data: [row] }, read_public_memorial_music_v1: { data: [row] } });
    await expect(signPublicSong(heard.client, "slug")).resolves.toBe("https://signed");
    // Une adresse, une écoute comptée ; la seconde lecture ne compte pas.
    expect(heard.names().filter((name) => name === "issue_public_memorial_music_v1")).toHaveLength(1);
    expect(heard.calls.find(([name]) => name === "sign")?.[1]).toEqual({ path: PATH, ttl: 300 });
    const lost = fake({ ...shared, issue_public_memorial_music_v1: { data: [row] }, read_public_memorial_music_v1: { data: [] } });
    await expect(signPublicSong(lost.client, "slug")).resolves.toBeNull();
  });
});

describe("le nettoyage", () => {
  const claim = { music_id: SONG, storage_path: PATH, claim: "c" };

  it("efface, puis le dit à la base ; un échec est rendu à la base", async () => {
    const remove = vi.spyOn(SupabaseMediaObjectStore.prototype, "removeObject").mockResolvedValueOnce().mockRejectedValueOnce(new Error("storage"));
    const done = fake({ claim_memorial_music_cleanup_v1: { data: [claim] }, finish_memorial_music_cleanup_v1: { data: true } });
    await expect(cleanSongs(done.client, { limit: 25 })).resolves.toEqual({ removed: 1, failed: 0 });
    expect(done.calls.at(-1)).toEqual(["finish_memorial_music_cleanup_v1", { p_music_id: SONG, p_claim: "c", p_removed: true }]);
    const kept = fake({ claim_memorial_music_cleanup_v1: { data: [claim] } });
    await expect(cleanSongs(kept.client, { memorialId: "m", limit: 5 })).resolves.toEqual({ removed: 0, failed: 1 });
    expect(kept.calls[0][1]).toEqual({ p_memorial_id: "m", p_limit: 5 });
    expect(kept.calls.at(-1)?.[1]).toMatchObject({ p_removed: false });
    expect(remove).toHaveBeenCalledWith({ path: PATH });
  });

  it("sans la migration, il n'y a rien à nettoyer", async () => {
    await expect(cleanSongs(fake({ claim_memorial_music_cleanup_v1: { error: { code: "PGRST202" } } }).client, { limit: 1 })).resolves.toEqual({ removed: 0, failed: 0 });
  });
});
