import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadMorePublicVideos, loadPublicVideoVisit, readPublicMemorialVideos } from "./public-video-playback";

/** VID-07 — lecture publique : seulement ce que la base autorise, toujours signé. */

const pem = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const VIDEO = { draft_video_id: "v-a", playback_id: "pb-a", verified_duration_ms: 12_000 };
const key = { keyId: "k", privateKeyPem: pem };
const deadline = Date.parse("2036-11-28T12:00:00.123Z");
const client = (data: unknown, error: unknown = null, term: unknown = [{ complete_until: null }]) => ({
  rpc: vi.fn(async (name: string) => name === "read_public_media_term_v1" ? { data: term, error: null } : { data, error }),
}) as unknown as SupabaseClient;

describe("VID-07 — lecture publique signée", () => {
  it("hommage publié en offre complète, vidéo dans la copie publiée : adresse signée 720p", async () => {
    const c = client([VIDEO]);
    const videos = await readPublicMemorialVideos({ client: c, slug: "elise", key, now: () => 0, mp4Available: false });
    expect(c.rpc).toHaveBeenCalledWith("read_public_memorial_videos_v1", { p_slug: "elise" });
    expect(videos).toHaveLength(1);
    expect(videos[0]).toMatchObject({ draftVideoId: "v-a", durationSeconds: 12 });
    expect(videos[0]!.playback.hlsUrl).toMatch(/^https:\/\/stream\.mux\.com\/pb-a\.m3u8\?token=/);
    expect(videos[0]!.playback.expiresAt).toBe(new Date(7_200_000).toISOString());
  });

  it("rien d'autorisé (offre gratuite, non publié, absent de la copie) : aucune adresse", async () => {
    await expect(readPublicMemorialVideos({ client: client([]), slug: "x", key, now: () => 0, mp4Available: false })).resolves.toEqual([]);
  });

  it("ligne incomplète ignorée ; erreur de base sans détail", async () => {
    await expect(readPublicMemorialVideos({ client: client([{ ...VIDEO, playback_id: null }]), slug: "x", key, now: () => 0, mp4Available: false })).resolves.toEqual([]);
    await expect(readPublicMemorialVideos({ client: client(null, { message: "secret detail" }), slug: "x", key, now: () => 0, mp4Available: false })).rejects.toThrow("Public video read failed.");
  });

  it("bounds the HLS, poster and MP4 JWTs to the last whole second before the contract deadline", async () => {
    const c = client([VIDEO], null, [{ complete_until: new Date(deadline).toISOString() }]);
    const [video] = await readPublicMemorialVideos({ client: c, slug: "x", key, now: () => deadline - 1000, mp4Available: true });
    expect(c.rpc).toHaveBeenLastCalledWith("read_public_media_term_v1", { p_slug: "x" });
    const { hlsUrl, posterUrl, mp4Url, expiresAt } = video.playback;
    const expiry = Math.floor(deadline / 1000);
    for (const url of [hlsUrl, posterUrl, mp4Url!]) {
      const payload = new URL(url).searchParams.get("token")!.split(".")[1];
      expect(JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))).toMatchObject({ exp: expiry });
    }
    // A fresh HLS segment request at the cutoff cannot use a still-valid JWT.
    expect(Date.parse(expiresAt)).toBe(expiry * 1000);
    expect(Date.parse(expiresAt)).toBeLessThan(deadline);
  });

  it.each([-1, 0, 1])("returns no playback when the current time is %i ms from the deadline", async (offset) => {
    const c = client([VIDEO], null, [{ complete_until: new Date(deadline).toISOString() }]);
    await expect(readPublicMemorialVideos({ client: c, slug: "x", key, now: () => deadline + offset, mp4Available: true })).resolves.toEqual([]);
  });

  it("refuses a stale candidate when its fresh database authorization is empty", async () => {
    const c = client([VIDEO], null, []);
    await expect(readPublicMemorialVideos({ client: c, slug: "x", key, now: () => 0, mp4Available: true })).resolves.toEqual([]);
  });
});

describe("10-B3-D — signature à la demande des vidéos supplémentaires", () => {
  const ENV = {
    HERITAGE_VIDEO_HOSTING: "enabled",
    MUX_TOKEN_ID: "id",
    MUX_TOKEN_SECRET: "secret",
    MUX_WEBHOOK_SECRET: "wh",
    MUX_SIGNING_KEY_ID: "k",
    MUX_SIGNING_KEY_PRIVATE: Buffer.from(pem, "utf8").toString("base64"),
    NEXT_PUBLIC_SITE_URL: "https://hommages.example",
  };
  const row = (id: string, ms = 60_000) => ({ draft_video_id: id, playback_id: `pb-${id}`, verified_duration_ms: ms });
  const SIX = ["v-1", "v-2", "v-3", "v-4", "v-5", "v-6"];
  const urls = (value: unknown) => JSON.stringify(value).match(/https:\/\/[^"]+/g) ?? [];

  it("visite : seules les trois premières vidéos DANS L'ORDRE PUBLIÉ sont signées ; les suivantes, décrites sans adresse", async () => {
    // La base rend les vidéos dans un ordre quelconque : c'est l'ordre de la copie publiée qui décide.
    const c = client([row("v-6"), row("v-2"), row("v-4", 75_000), row("v-1"), row("v-5"), row("v-3")]);
    const visit = await loadPublicVideoVisit({ slug: "s", client: c, order: SIX, env: ENV, now: () => 0 });
    expect(Object.keys(visit.playback)).toEqual(["v-1", "v-2", "v-3"]);
    expect(visit.deferred).toEqual({ "v-4": { durationSeconds: 75 }, "v-5": { durationSeconds: 60 }, "v-6": { durationSeconds: 60 } });
    // Aucune adresse (flux, vignette, MP4) pour les vidéos 4 à 6.
    expect(urls(visit).some((u) => /pb-v-[456]/.test(u))).toBe(false);
    expect(urls(visit.deferred)).toEqual([]);
  });

  it("visite : une vidéo autorisée absente de la copie publiée n'est ni signée ni décrite ; trois vidéos ou moins : rien de différé", async () => {
    const c = client([row("v-1"), row("v-x"), row("v-2")]);
    const visit = await loadPublicVideoVisit({ slug: "s", client: c, order: ["v-1", "v-2"], env: ENV, now: () => 0 });
    expect(Object.keys(visit.playback)).toEqual(["v-1", "v-2"]);
    expect(visit.deferred).toEqual({});
  });

  it("visite : hébergement non configuré, rien d'autorisé, échéance dépassée ou erreur : aucune vidéo, rien d'annoncé", async () => {
    const empty = { playback: {}, deferred: {} };
    await expect(loadPublicVideoVisit({ slug: "s", client: client(SIX.map((id) => row(id))), order: SIX, env: {}, now: () => 0 })).resolves.toEqual(empty);
    await expect(loadPublicVideoVisit({ slug: "s", client: client([]), order: SIX, env: ENV, now: () => 0 })).resolves.toEqual(empty);
    const ended = client(SIX.map((id) => row(id)), null, [{ complete_until: new Date(deadline).toISOString() }]);
    await expect(loadPublicVideoVisit({ slug: "s", client: ended, order: SIX, env: ENV, now: () => deadline })).resolves.toEqual(empty);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(loadPublicVideoVisit({ slug: "s", client: client(null, { message: "secret detail" }), order: SIX, env: ENV, now: () => 0 })).resolves.toEqual(empty);
    expect(spy).toHaveBeenCalledWith("Video: public read unavailable");
    spy.mockRestore();
  });

  it("demande : les droits sont RELUS ; seules les vidéos demandées ET autorisées à cet instant sont signées", async () => {
    const c = client([row("v-1"), row("v-4"), row("v-5")]);
    const more = await loadMorePublicVideos({ slug: "s", client: c, ids: ["v-4", "v-5", "v-6"], env: ENV, now: () => 0 });
    expect(c.rpc).toHaveBeenCalledWith("read_public_memorial_videos_v1", { p_slug: "s" });
    expect(c.rpc).toHaveBeenCalledWith("read_public_media_term_v1", { p_slug: "s" });
    expect(Object.keys(more)).toEqual(["v-4", "v-5"]);
    expect(more["v-4"]!.hlsUrl).toMatch(/^https:\/\/stream\.mux\.com\/pb-v-4\.m3u8\?token=/);
  });

  it("demande : droits fermés pendant la visite (retrait, offre, suppression), échéance atteinte : rien n'est signé", async () => {
    await expect(loadMorePublicVideos({ slug: "s", client: client([]), ids: ["v-4"], env: ENV, now: () => 0 })).resolves.toEqual({});
    await expect(loadMorePublicVideos({ slug: "s", client: client([row("v-4")], null, []), ids: ["v-4"], env: ENV, now: () => 0 })).resolves.toEqual({});
    const ended = client([row("v-4")], null, [{ complete_until: new Date(deadline).toISOString() }]);
    await expect(loadMorePublicVideos({ slug: "s", client: ended, ids: ["v-4"], env: ENV, now: () => deadline })).resolves.toEqual({});
  });

  it.each([
    ["aucun identifiant", []],
    ["plus de six identifiants", ["a", "b", "c", "d", "e", "f", "g"]],
    ["identifiant non textuel", [42]],
    ["identifiant vide", [""]],
    ["doublon", ["v-4", "v-4"]],
  ])("demande invalide (%s) : rien n'est lu ni signé", async (_label, ids) => {
    const c = client([row("v-4")]);
    await expect(loadMorePublicVideos({ slug: "s", client: c, ids: ids as unknown[], env: ENV, now: () => 0 })).resolves.toEqual({});
    expect(c.rpc).not.toHaveBeenCalled();
  });
});
