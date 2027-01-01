import { beforeEach, describe, expect, it, vi } from "vitest";

/** 07-MUSIQUE — la route de la chanson : la famille de CET hommage, et elle seule. */
const auth = vi.hoisted(() => ({ authorizeMemorialForRequest: vi.fn(), getHeritageActor: vi.fn() }));
vi.mock("@/lib/auth/heritage-session", () => auth);
const songs = vi.hoisted(() => ({ cleanSongs: vi.fn(async () => ({})), readOwnerSong: vi.fn(), saveSong: vi.fn(), signOwnerSong: vi.fn(async () => "https://signed/song") }));
vi.mock("@/lib/memorial/music/server-songs", () => songs);
const createServiceRoleSupabaseClient = vi.hoisted(() => vi.fn((options?: unknown) => ({ options })));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient }));

const { GET, POST, DELETE } = await import("./route");
const { SONG_MAX_BYTES } = await import("@/lib/memorial/music/song-rules");

const context = { params: Promise.resolve({ memorialId: "claimed" }) };
const details = { fileName: "Notre chanson.mp3", declaration: "2027-01", language: "fr" };
function post(body: BodyInit = new Uint8Array([1, 2, 3]), headers: Record<string, string> = {}, sent: unknown = details) {
  return POST(new Request("https://heritage.test/builder/claimed/musique", {
    method: "POST", body, headers: { "content-type": "audio/mpeg", "x-heritage-song": encodeURIComponent(JSON.stringify(sent)), ...headers },
  }), context);
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.authorizeMemorialForRequest.mockResolvedValue({ status: "granted", memorialId: "authorized", ownerId: "owner" });
  auth.getHeritageActor.mockResolvedValue({ identity: { id: "auth-user" } });
  songs.saveSong.mockResolvedValue({ status: "saved", id: "song", title: "Notre chanson", durationMs: 60_000 });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("enregistrer", () => {
  it("prend l'identité et l'hommage de la session, jamais de la demande", async () => {
    const response = await post();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(songs.saveSong).toHaveBeenCalledWith(expect.anything(), {
      memorialId: "authorized", ownerId: "owner", authUserId: "auth-user", bytes: Buffer.from([1, 2, 3]), ...details,
    });
    await expect(response.json()).resolves.toMatchObject({ status: "saved", id: "song" });
  });

  it("une autre famille, un visiteur, un autre site ou un autre type : même refus, rien n'est lu", async () => {
    auth.authorizeMemorialForRequest.mockResolvedValue({ status: "denied" });
    const denied = await post();
    auth.authorizeMemorialForRequest.mockResolvedValue({ status: "granted", memorialId: "authorized", ownerId: "owner" });
    for (const response of [denied, await post(undefined, { "sec-fetch-site": "cross-site" }), await post(undefined, { "content-type": "text/plain" })]) {
      expect(response.status).toBe(404);
      expect(await response.text()).toBe("");
    }
    expect(songs.saveSong).not.toHaveBeenCalled();
    expect(createServiceRoleSupabaseClient).not.toHaveBeenCalled();
  });

  it.each([
    [{ ...details, declaration: "2020-01" }], [{ ...details, declaration: undefined }], [{ ...details, language: "de" }], ["rien"], [null],
  ])("sans la déclaration en vigueur, rien n'est enregistré : %j", async (sent) => {
    const response = await post(undefined, {}, sent);
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ status: "refused", reason: "declaration" });
    expect(songs.saveSong).not.toHaveBeenCalled();
  });

  it("abandonne un envoi trop lourd, quoi qu'annonce son en-tête", async () => {
    const response = await post(new Uint8Array(SONG_MAX_BYTES + 1), { "content-length": "3" });
    expect(response.status).toBe(413);
    expect(songs.saveSong).not.toHaveBeenCalled();
  });

  it("dit un refus de la base, et une panne sans détail", async () => {
    songs.saveSong.mockResolvedValueOnce({ status: "refused", reason: "too_many" });
    expect((await post()).status).toBe(422);
    songs.saveSong.mockRejectedValueOnce(new Error("secret interne"));
    const failed = await post();
    expect(failed.status).toBe(503);
    expect(await failed.text()).not.toContain("secret");
  });
});

describe("réécouter et nettoyer", () => {
  it("redirige vers une adresse signée, jamais mise en cache ; rien pour une chanson retirée ou absente", async () => {
    songs.readOwnerSong.mockResolvedValue({ song: { usable: true, storagePath: "p" } });
    const response = await GET(new Request("https://heritage.test/x"), context);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("https://signed/song");
    expect(response.headers.get("cache-control")).toContain("no-store");
    for (const song of [null, { usable: false }]) {
      songs.readOwnerSong.mockResolvedValue({ song });
      expect((await GET(new Request("https://heritage.test/x"), context)).status).toBe(404);
    }
    auth.authorizeMemorialForRequest.mockResolvedValue({ status: "denied" });
    expect((await GET(new Request("https://heritage.test/x"), context)).status).toBe(404);
  });

  it("ne nettoie que cet hommage, et n'échoue jamais", async () => {
    songs.cleanSongs.mockRejectedValueOnce(new Error("storage"));
    const remove = (headers = {}) => DELETE(new Request("https://heritage.test/x", { method: "DELETE", headers }), context);
    expect((await remove()).status).toBe(204);
    expect(songs.cleanSongs).toHaveBeenCalledWith({ options: { confirmStorageDeletion: true } }, { memorialId: "authorized", limit: 5 });
    expect((await remove({ "sec-fetch-site": "cross-site" })).status).toBe(404);
  });
});
