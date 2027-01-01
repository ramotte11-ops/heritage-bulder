import { afterEach, describe, expect, it, vi } from "vitest";
import handler, { config } from "../../netlify/functions/media-sweep.mjs";
import { createServerScheduledMediaSweepDeps } from "./server-scheduled-media-sweep";
import { runScheduledMediaSweep } from "./scheduled-media-sweep";
import { runScheduledMemorialDeletionPurge } from "../owner/server-memorial-deletion-purge";
import { resumeNextMemorialDeletion } from "../owner/server-deletion-register";
import { cleanSongs } from "../memorial/music/server-songs";
import { createServiceRoleSupabaseClient } from "../supabase/service-role-client";

vi.mock("./server-scheduled-media-sweep", () => ({ createServerScheduledMediaSweepDeps: vi.fn(() => ({})) }));
vi.mock("./scheduled-media-sweep", { spy: true });
vi.mock("../owner/server-memorial-deletion-purge", () => ({ runScheduledMemorialDeletionPurge: vi.fn() }));
vi.mock("../memorial/music/server-songs", () => ({ cleanSongs: vi.fn(async () => ({ removed: 0, failed: 0 })) }));
vi.mock("../supabase/service-role-client", () => ({ createServiceRoleSupabaseClient: vi.fn(() => ({ fake: "service-role" })) }));
vi.mock("../owner/server-deletion-register", () => ({ resumeNextMemorialDeletion: vi.fn(async () => null) }));

const request = new Request("https://example.invalid", { method: "POST" });
const production = { deploy: { context: "production", published: true } };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("point d'entrée Netlify du nettoyage des photos abandonnées", () => {
  it("est planifié chaque heure et inerte par défaut ou en cas de valeur inconnue", async () => {
    expect(config).toEqual({ schedule: "0 * * * *" });
    for (const mode of [undefined, "yes"]) {
      vi.stubEnv("HERITAGE_MEDIA_SWEEP_MODE", mode);
      expect((await handler(request, production)).status).toBe(204);
    }
    expect(createServerScheduledMediaSweepDeps).not.toHaveBeenCalled();
    expect(runScheduledMediaSweep).not.toHaveBeenCalled();
  });

  it("est inerte dans les previews et les déploiements non publiés", async () => {
    vi.stubEnv("HERITAGE_MEDIA_SWEEP_MODE", "apply");
    vi.stubEnv("HERITAGE_MEMORIAL_DELETION", "enabled");
    expect((await handler(request, { deploy: { context: "deploy-preview", published: true } })).status).toBe(204);
    expect((await handler(request, { deploy: { context: "production", published: false } })).status).toBe(204);
    expect(createServerScheduledMediaSweepDeps).not.toHaveBeenCalled();
    expect(runScheduledMemorialDeletionPurge).not.toHaveBeenCalled();
    expect(cleanSongs).not.toHaveBeenCalled();
  });

  it("07-MUSIQUE — efface les fichiers musicaux inutiles sans aucun réglage, par lot borné", async () => {
    vi.mocked(cleanSongs).mockResolvedValueOnce({ removed: 2, failed: 1 }).mockRejectedValueOnce(new Error("détail privé"));
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await handler(request, production)).status).toBe(204);
    expect(createServiceRoleSupabaseClient).toHaveBeenCalledWith({ confirmStorageDeletion: true });
    expect(cleanSongs).toHaveBeenCalledExactlyOnceWith({ fake: "service-role" }, { limit: 25 });
    expect(log).toHaveBeenCalledExactlyOnceWith("memorial-music-cleanup removed=2 retried=1");
    expect((await handler(request, production)).status).toBe(500);
    expect(error).toHaveBeenCalledExactlyOnceWith("memorial-music-cleanup failed");
  });

  it("laisse le balayage existant s'exécuter si la purge 11-C échoue", async () => {
    vi.stubEnv("HERITAGE_MEDIA_SWEEP_MODE", "dry-run");
    vi.stubEnv("HERITAGE_MEMORIAL_DELETION", "enabled");
    vi.mocked(runScheduledMemorialDeletionPurge).mockRejectedValueOnce(new Error("détail privé"));
    vi.mocked(runScheduledMediaSweep).mockResolvedValueOnce({
      mode: "dry-run", examined: 0, reclaimable: 0, blockedLifecycle: 0, skipped: 0, reclaimed: 0,
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
    expect((await handler(request, production)).status).toBe(500);
    expect(runScheduledMediaSweep).toHaveBeenCalledOnce();
    expect(resumeNextMemorialDeletion).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledExactlyOnceWith("memorial-deletion-purge failed");
  });

  it("suspend les deux circuits pendant une reprise sans preuve", async () => {
    vi.stubEnv("HERITAGE_MEDIA_SWEEP_MODE", "apply");
    vi.stubEnv("HERITAGE_MEMORIAL_DELETION", "enabled");
    vi.stubEnv("HERITAGE_RECOVERY_INCIDENT", "e09cd9bc-234b-4790-a691-51e642fc9dd9");
    expect((await handler(request, production)).status).toBe(503);
    expect(resumeNextMemorialDeletion).not.toHaveBeenCalled();
    expect(runScheduledMemorialDeletionPurge).not.toHaveBeenCalled();
    expect(runScheduledMediaSweep).not.toHaveBeenCalled();
    expect(cleanSongs).not.toHaveBeenCalled();
  });

  it.each(["dry-run", "apply"] as const)("transmet %s avec un lot borné et journalise les compteurs", async (mode) => {
    vi.stubEnv("HERITAGE_MEDIA_SWEEP_MODE", mode);
    vi.mocked(runScheduledMediaSweep).mockResolvedValueOnce({ mode, examined: 1, reclaimable: 1, blockedLifecycle: 0, skipped: 0, reclaimed: 0 });
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    expect((await handler(request, production)).status).toBe(204);
    expect(runScheduledMediaSweep).toHaveBeenCalledWith(vi.mocked(createServerScheduledMediaSweepDeps).mock.results[0].value, { mode, limit: 25 });
    expect(log).toHaveBeenCalledWith(`media-sweep mode=${mode} examined=1 reclaimable=1 blocked=0 skipped=0 reclaimed=0`);
  });

  it("signale un échec sans recopier l'erreur de l'adaptateur", async () => {
    vi.stubEnv("HERITAGE_MEDIA_SWEEP_MODE", "dry-run");
    vi.mocked(runScheduledMediaSweep).mockRejectedValueOnce(new Error("détail privé"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await handler(request, production);
    expect(response.status).toBe(500);
    expect(await response.text()).toBe("");
    expect(log).toHaveBeenCalledExactlyOnceWith("media-sweep mode=dry-run failed");
  });
});
