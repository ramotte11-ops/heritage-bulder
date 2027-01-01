import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminMusicItem, AdminMusicTrack, MusicListens } from "@/lib/admin/memorial-music";

/** 07-MUSIQUE — l'administration : lire, écouter, suspendre, retirer, garder trace. */
const gate = vi.hoisted(() => ({ requireAdminForRequest: vi.fn(), requireAdminIdentityForRequest: vi.fn() }));
vi.mock("@/lib/admin/admin-session", () => gate);
const { rpc, createSignedUrl, cleanSongs, revalidatePath } = vi.hoisted(() => ({ rpc: vi.fn(), createSignedUrl: vi.fn(), cleanSongs: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient: () => ({ rpc, storage: { from: () => ({ createSignedUrl }) } }) }));
vi.mock("@/lib/memorial/music/server-songs", () => ({ cleanSongs }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); }, unstable_rethrow: () => {}, useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("../_components/NotificationBell", () => ({ NotificationBell: () => null, NotificationBellLoading: () => null, BellPictogram: () => null }));

const { default: Page, dynamic } = await import("./page");
const { moderateMusicAction } = await import("./actions");
const { GET } = await import("./[memorialId]/[musicId]/route");

const MEMORIAL = "0b8f3c1e-5a4d-4c2b-9e7f-000000000001";
const SONG = "0b8f3c1e-5a4d-4c2b-9e7f-000000000002";
const ADMIN = "a0000000-0000-4000-8000-000000000001";
const FAMILY = "f0000000-0000-4000-8000-000000000001";
const AT = "2027-01-02T09:30:00+00:00";
const track = (over: Partial<AdminMusicTrack> = {}): AdminMusicTrack => ({
  id: SONG, title: "Notre valse", status: "ready", durationMs: 180_000, sizeBytes: 2_880_000, sha256: "a".repeat(64), createdAt: AT,
  withdrawnAt: null, fileDeletedAt: null, declaration: { authUserId: FAMILY, declaredAt: AT, textVersion: "2027-01", language: "fr" }, ...over,
});
const item = (over: Partial<AdminMusicItem> = {}): AdminMusicItem => ({
  memorialId: MEMORIAL, slug: "95bd2601eac8", ownerId: "owner", accessLevel: "complet", name: "Élise Martin", visible: true, suspendedAt: null,
  openReports: 1, listensToday: 12, listensThisMonth: 1340, publishedMusicId: SONG, draftMusicId: SONG, tracks: [track()],
  reports: [{ id: "r1", musicId: SONG, reason: "rights", message: "<b>C'est mon œuvre</b>", contact: "ayant.droit@example.org", createdAt: AT, closedAt: null }],
  interventions: [], ...over,
});
const LISTENS: MusicListens = { month: 2000, monthlyWatch: 25_000, monthlyMax: 50_000, dailyWatch: 500, dailyMax: 5_000 };
const answer = (items: AdminMusicItem[], total = items.length, listens = LISTENS) => rpc.mockResolvedValue({ data: { total, items, listens }, error: null });
const render = async (params: Record<string, string> = {}) => renderToStaticMarkup(await Page({ searchParams: Promise.resolve(params) }));
const act = (fields: Record<string, string>) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return moderateMusicAction(null, form);
};

beforeEach(() => {
  vi.resetAllMocks();
  gate.requireAdminForRequest.mockResolvedValue({ status: "granted" });
  gate.requireAdminIdentityForRequest.mockResolvedValue({ status: "granted", adminAuthUserId: ADMIN });
  cleanSongs.mockResolvedValue({ removed: 1, failed: 0 });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("la page", () => {
  it("404 sans accès, et rien n'est lu", async () => {
    gate.requireAdminForRequest.mockResolvedValue({ status: "denied" });
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(rpc).not.toHaveBeenCalled();
    expect(dynamic).toBe("force-dynamic");
  });

  it("identifie l'hommage, le contenu, la déclaration et le signalement", async () => {
    answer([item()]);
    const markup = await render();
    for (const text of ["Élise Martin", ">Diffusée<", "1 signalement à traiter", "Notre valse", "2,9 Mo", "publiée · dans le brouillon", "Droits revendiqués",
      "&lt;b&gt;C&#x27;est mon œuvre&lt;/b&gt;", "ayant.droit@example.org", "Je confirme disposer des droits et autorisations nécessaires pour diffuser cette musique dans cet hommage.",
      "2027-01 (fr)", FAMILY, `SHA-256 ${"a".repeat(64)}`, "Suspendre la musique", "Retirer ce fichier", "Clore les signalements", `/admin/musique/${MEMORIAL}/${SONG}`]) {
      expect(markup).toContain(text);
    }
    expect(markup).toContain('preload="none"');
    expect(markup).not.toContain("song.mp3");
  });

  it("dit ce que le public entend réellement", async () => {
    const cases: [Partial<AdminMusicItem>, string][] = [
      [{ suspendedAt: AT }, "Musique suspendue"], [{ publishedMusicId: null, accessLevel: "avis" }, "Préparée, non publiée"],
      [{ tracks: [track({ status: "deleted", withdrawnAt: AT, fileDeletedAt: AT })] }, "Musique retirée"], [{ visible: false }, "Hommage hors ligne"],
    ];
    for (const [over, label] of cases) {
      answer([item(over)]);
      expect(await render()).toContain(`<li>${label}</li>`);
    }
    // Fichier effacé : ni écoute, ni second retrait ; la déclaration reste consultable.
    answer([item(cases[2][0])]);
    const gone = await render();
    expect(gone).not.toContain("<audio");
    expect(gone).not.toContain("Retirer ce fichier");
    expect(gone).toContain("Texte accepté");
  });

  it("montre les écoutes, celles qui sont inhabituelles, et un plafond atteint", async () => {
    answer([item()]);
    const calm = (await render()).replace(/[\u00a0\u202f]/g, " ");
    expect(calm).toContain("12 écoutes aujourd’hui, 1 340 écoutes ce mois-ci.");
    expect(calm).toContain("2 000 écoutes ce mois-ci pour tous les hommages, sur 50 000 au plus.");
    expect(calm).not.toContain("Écoutes inhabituelles");
    answer([item({ listensToday: 500 })]);
    expect(await render()).toMatch(/Écoutes inhabituelles[^]*Suspendre la musique/);
    answer([item({ listensToday: 5_000 })]);
    expect(await render()).toContain("<li>Au silence jusqu’à demain : plafond du jour atteint</li>");
    answer([item()], 1, { ...LISTENS, monthlyMax: 0 });
    expect(await render()).toContain("<li>Au silence : plafond du mois atteint pour le site</li>");
  });

  it("cherche par adresse publique et garde la recherche d'une page à l'autre", async () => {
    answer([item()], 41);
    const markup = await render({ q: "https://heritage.example/hommage/95bd2601eac8?x=1", page: "2" });
    expect(rpc).toHaveBeenCalledWith("admin_music_read_v1", { p_search: "95bd2601eac8", p_limit: 20, p_offset: 20 });
    expect(markup).toContain("Page 2 sur 3");
    expect(markup).toContain("/admin/musique?q=95bd2601eac8&amp;page=3");
  });

  it("une panne ne dit jamais « aucune musique »", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
    expect(await render()).not.toContain("Aucun hommage");
  });
});

describe("les interventions", () => {
  it("suspend au nom de la session, avec la note, et relit la page", async () => {
    rpc.mockResolvedValue({ data: "done", error: null });
    await expect(act({ memorialId: MEMORIAL, action: "suspend", note: " courrier reçu ", adminAuthUserId: FAMILY })).resolves.toBe("done");
    expect(rpc).toHaveBeenCalledWith("admin_music_moderate_v1", { p_memorial_id: MEMORIAL, p_admin_auth_user_id: ADMIN, p_action: "suspend", p_music_id: null, p_note: "courrier reçu" });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/musique");
    expect(cleanSongs).not.toHaveBeenCalled();
  });

  it("retire un fichier précis et l'efface aussitôt ; un stockage en panne n'annule pas le retrait", async () => {
    rpc.mockResolvedValue({ data: "done", error: null });
    cleanSongs.mockRejectedValue(new Error("storage"));
    await expect(act({ memorialId: MEMORIAL, action: "withdraw", musicId: SONG })).resolves.toBe("done");
    expect(cleanSongs).toHaveBeenCalledWith(expect.anything(), { memorialId: MEMORIAL, limit: 5 });
  });

  it("refuse ce qui est incomplet, inconnu ou non autorisé", async () => {
    for (const fields of [{ memorialId: MEMORIAL, action: "withdraw" }, { memorialId: MEMORIAL, action: "suspend", musicId: SONG }, { memorialId: "x", action: "suspend" }, { memorialId: MEMORIAL, action: "delete" }] as Record<string, string>[]) {
      await expect(act(fields)).resolves.toBe("failed");
    }
    expect(rpc).not.toHaveBeenCalled();
    gate.requireAdminIdentityForRequest.mockResolvedValue({ status: "denied" });
    await expect(act({ memorialId: MEMORIAL, action: "suspend" })).resolves.toBe("denied");
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("l'écoute", () => {
  const listen = (memorialId = MEMORIAL, musicId = SONG) => GET(new Request("https://heritage.test/x"), { params: Promise.resolve({ memorialId, musicId }) });
  it("adresse de courte durée pour l'administration seule", async () => {
    createSignedUrl.mockResolvedValue({ data: { signedUrl: "https://signed/song" } });
    const response = await listen();
    expect([response.status, response.headers.get("location"), response.headers.get("cache-control")]).toEqual([302, "https://signed/song", "private, no-store"]);
    expect(createSignedUrl).toHaveBeenCalledWith(`${MEMORIAL}/${SONG}/song.mp3`, 300);
    gate.requireAdminForRequest.mockResolvedValue({ status: "denied" });
    expect((await listen()).status).toBe(404);
    expect((await listen("../autre")).status).toBe(404);
    expect(createSignedUrl).toHaveBeenCalledTimes(1);
  });
});
