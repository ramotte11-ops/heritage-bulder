import type { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const signPublicSong = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/memorial/music/server-songs", () => ({ signPublicSong }));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient: () => ({ fake: "service-role" }) }));
const { GET } = await import("./route");
const get = (slug = "95bd2601eac8") => GET(new Request("https://heritage.test/hommage/x/musique") as NextRequest, { params: Promise.resolve({ slug }) });

/** 07-MUSIQUE — l'adresse publique de la chanson. */
describe("/hommage/[slug]/musique", () => {
  beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });

  it("redirige vers une adresse de courte durée, jamais mise en cache", async () => {
    signPublicSong.mockResolvedValue("https://signed/song");
    const response = await get();
    expect(signPublicSong).toHaveBeenCalledWith({ fake: "service-role" }, "95bd2601eac8");
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("https://signed/song");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("une adresse impossible ne consulte pas la base", async () => {
    signPublicSong.mockClear();
    expect((await get("../autre")).status).toBe(404);
    expect(signPublicSong).not.toHaveBeenCalled();
  });

  it("un seul refus, sans motif ; une panne sans détail", async () => {
    signPublicSong.mockResolvedValueOnce(null);
    const refused = await get();
    expect([refused.status, await refused.text(), refused.headers.get("location")]).toEqual([404, "", null]);
    signPublicSong.mockRejectedValueOnce(new Error("secret"));
    const failed = await get();
    expect([failed.status, await failed.text()]).toEqual([503, ""]);
  });
});
