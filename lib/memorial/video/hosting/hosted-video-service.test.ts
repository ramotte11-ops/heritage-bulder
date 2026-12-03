import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createHostedVideoService } from "./hosted-video-service";
import type { HostedVideoRepository, HostedVideoRow } from "./hosted-video-repository";
import { MuxApiError, type MuxApi, type MuxDeletionInventory } from "./mux-api";

/**
 * VID-07 — orchestration, avec un dépôt et une API Mux SIMULÉS. Les règles de
 * capacité elles-mêmes sont prouvées en SQL (scripts/db/test-local.sh,
 * section VID-07) ; ici : l'ordre des opérations, le nettoyage chez Mux,
 * la réconciliation et l'absence de fausse réussite.
 */

const pem = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const NOW = Date.parse("2026-11-25T12:00:00.000Z");

function repo(overrides: Partial<HostedVideoRepository> = {}): HostedVideoRepository {
  return {
    runOrdinaryCleanup: vi.fn(async (_id, _operation, _resource, remove) => { await remove(); return true; }),
    reserve: vi.fn(async () => ({ outcome: "reserved" as const, videoId: "vid-1" })),
    attachUpload: vi.fn(async () => "attached" as const),
    failUpload: vi.fn(async () => {}),
    cancelUpload: vi.fn(async () => ({ outcome: "cancelled" as const, uploadId: "up-1" })),
    applyEvent: vi.fn(async () => ({ outcome: "applied" as const, videoId: "vid-1", assetToDelete: null, supersededAsset: null })),
    listForOwner: vi.fn(async () => []),
    listToReconcile: vi.fn(async () => []),
    requestRemoval: vi.fn(async () => ({ refused: false, rows: [] })),
    confirmDeleted: vi.fn(async () => {}),
    claimForReconcile: vi.fn(async () => []),
    finishReconcile: vi.fn(async () => {}),
    knownAssets: vi.fn(async () => new Set<string>()),
    releaseSuperseded: vi.fn(async () => []),
    readMuxScan: vi.fn(async () => ({ outcome: "ambiguous" as const, checkpoint: null })),
    saveMuxScan: vi.fn(async () => "saved" as const),
    recordUpload: vi.fn(async () => "recorded" as const),
    confirmAbsent: vi.fn(async () => "confirmed" as const),
    ...overrides,
  };
}

type CleanupMux = MuxApi & Pick<MuxDeletionInventory, "listAssetsFromUpload" | "listDirectUploads" | "getDeletionUpload">;

function mux(overrides: Partial<CleanupMux> = {}): CleanupMux {
  return {
    createDirectUpload: vi.fn(async () => ({ uploadId: "up-1", url: "https://upload.example/up-1", expiresAt: "2026-11-25T13:00:00.000Z" })),
    getUpload: vi.fn(async () => ({ status: "waiting" as const, assetId: null })),
    cancelUpload: vi.fn(async () => {}),
    getAsset: vi.fn(async () => null),
    deleteAsset: vi.fn(async () => {}),
    listAssets: vi.fn(async () => []),
    listAssetsFromUpload: vi.fn(async () => []),
    listDirectUploads: vi.fn(async () => []),
    getDeletionUpload: vi.fn(async () => null),
    ...overrides,
  };
}

function service(r = repo(), m = mux(), mp4Fallback = false) {
  return { r, m, s: createHostedVideoService({ repository: r, mux: m, playbackKey: { keyId: "k", privateKeyPem: pem }, corsOrigin: "https://heritage.example", mp4Fallback, now: () => NOW }) };
}

const row = (over: Partial<HostedVideoRow>): HostedVideoRow => ({
  videoId: "vid-1",
  draftVideoId: "v-a",
  status: "ready",
  declaredDurationMs: 100000,
  verifiedDurationMs: 100400,
  playbackId: "pb-1",
  uploadExpiresAt: null,
  failureReason: null,
  updatedAt: "2026-11-25T11:00:00.000Z",
  uploadId: "up-1",
  assetId: "as-1",
  ...over,
});

describe("VID-07 — demande d'envoi", () => {
  it("réservation sous verrou, PUIS adresse Mux (passthrough = ligne), PUIS rattachement ; durée annoncée en ms arrondies vers le haut", async () => {
    const { r, m, s } = service();
    await expect(s.requestUpload({ ownerId: "o", memorialId: "m", draftVideoId: "v-a", declaredDurationSeconds: 268.4001 })).resolves.toEqual({
      status: "granted",
      videoId: "vid-1",
      uploadUrl: "https://upload.example/up-1",
      expiresAt: "2026-11-25T13:00:00.000Z",
    });
    expect(r.reserve).toHaveBeenCalledWith({ ownerId: "o", memorialId: "m", draftVideoId: "v-a", declaredDurationMs: 268401 });
    expect(m.createDirectUpload).toHaveBeenCalledWith({ videoId: "vid-1", corsOrigin: "https://heritage.example", mp4Fallback: false });
    expect(r.attachUpload).toHaveBeenCalledWith({ videoId: "vid-1", uploadId: "up-1", expiresAt: "2026-11-25T13:00:00.000Z" });
  });

  it("durée inconnue transmise comme inconnue (jamais zéro)", async () => {
    const { r, s } = service();
    await s.requestUpload({ ownerId: "o", memorialId: "m", draftVideoId: "v-a", declaredDurationSeconds: null });
    expect(r.reserve).toHaveBeenCalledWith(expect.objectContaining({ declaredDurationMs: null }));
  });

  it.each(["refused_too_many", "refused_duration", "refused_offer", "refused", "refused_in_progress", "refused_unknown_pending"] as const)(
    "refus de la base (%s) : aucune adresse Mux n'est créée",
    async (outcome) => {
      const { m, s } = service(repo({ reserve: vi.fn(async () => ({ outcome, videoId: null })) }));
      await expect(s.requestUpload({ ownerId: "o", memorialId: "m", draftVideoId: "v-a", declaredDurationSeconds: 10 })).resolves.toEqual({ status: "refused", reason: outcome });
      expect(m.createDirectUpload).not.toHaveBeenCalled();
    },
  );

  it("Mux indisponible : la réservation est libérée, aucune fausse réussite", async () => {
    const { r, s } = service(repo(), mux({ createDirectUpload: vi.fn(async () => { throw new Error("down"); }) }));
    await expect(s.requestUpload({ ownerId: "o", memorialId: "m", draftVideoId: "v-a", declaredDurationSeconds: 10 })).resolves.toEqual({ status: "unavailable" });
    expect(r.failUpload).toHaveBeenCalledWith({ videoId: "vid-1", reason: "hosting_unavailable" });
  });

  it("rattachement refusé (course) : l'adresse Mux est annulée", async () => {
    const { m, s } = service(repo({ attachUpload: vi.fn(async () => "not_reserved" as const) }));
    await expect(s.requestUpload({ ownerId: "o", memorialId: "m", draftVideoId: "v-a", declaredDurationSeconds: 10 })).resolves.toEqual({ status: "unavailable" });
    expect(m.cancelUpload).toHaveBeenCalledWith("up-1");
  });

  it("diffère l'annulation d'un envoi rattaché tardivement pendant une fermeture préparée", async () => {
    const { r, m, s } = service(repo({
      attachUpload: vi.fn(async () => "not_reserved" as const), runOrdinaryCleanup: vi.fn(async () => false),
    }));
    await expect(s.requestUpload({ ownerId: "o", memorialId: "m", draftVideoId: "v-a", declaredDurationSeconds: 10 }))
      .resolves.toEqual({ status: "unavailable" });
    expect(r.runOrdinaryCleanup).toHaveBeenCalledWith("vid-1", "mux-cancel-upload", "up-1", expect.any(Function));
    expect(m.cancelUpload).not.toHaveBeenCalled();
  });
});

describe("VID-07 — notifications et nettoyage", () => {
  it("diffère les décisions de nettoyage déjà émises si la fermeture a été préparée entre-temps", async () => {
    const { r, m, s } = service(repo({
      runOrdinaryCleanup: vi.fn(async () => false),
      applyEvent: vi.fn(async () => ({ outcome: "rejected" as const, videoId: "vid-2", assetToDelete: "as-2", supersededAsset: "as-1" })),
    }));
    await s.handleEvent({ eventId: "e", type: "asset_ready", videoId: "vid-2", uploadId: null, assetId: "as-2", playbackId: "pb", durationMs: 250000 });
    await expect(s.reconcileOne({ videoId: "vid-2", memorialId: "m", status: "deletion_requested",
      uploadId: null, assetId: "as-2", uploadExpiresAt: null })).resolves.toBe("waiting");
    expect(m.deleteAsset).not.toHaveBeenCalled();
    expect(r.confirmDeleted).not.toHaveBeenCalled();
  });
  it("vidéo refusée (600 s dépassées une fois mesurée) : son asset est supprimé, puis la suppression confirmée", async () => {
    const { r, m, s } = service(repo({ applyEvent: vi.fn(async () => ({ outcome: "rejected" as const, videoId: "vid-2", assetToDelete: "as-2", supersededAsset: null })) }));
    await s.handleEvent({ eventId: "e", type: "asset_ready", videoId: "vid-2", uploadId: null, assetId: "as-2", playbackId: "pb", durationMs: 250000 });
    expect(m.deleteAsset).toHaveBeenCalledWith("as-2");
    expect(r.confirmDeleted).toHaveBeenCalledWith("vid-2");
  });

  it("remplacement accepté : l'ancienne vidéo est supprimée chez Mux seulement à ce moment", async () => {
    const { m, s } = service(repo({ applyEvent: vi.fn(async () => ({ outcome: "accepted" as const, videoId: "new", assetToDelete: null, supersededAsset: "as-old" })) }));
    await s.handleEvent({ eventId: "e", type: "asset_ready", videoId: "new", uploadId: null, assetId: "as-new", playbackId: "pb", durationMs: 1000 });
    expect(m.deleteAsset).toHaveBeenCalledTimes(1);
    expect(m.deleteAsset).toHaveBeenCalledWith("as-old");
  });

  it("événement rejoué (duplicate) : rien n'est supprimé deux fois", async () => {
    const { m, s } = service(repo({ applyEvent: vi.fn(async () => ({ outcome: "duplicate" as const, videoId: null, assetToDelete: null, supersededAsset: null })) }));
    await s.handleEvent({ eventId: "e", type: "asset_ready", videoId: "v", uploadId: null, assetId: "a", playbackId: "p", durationMs: 1 });
    expect(m.deleteAsset).not.toHaveBeenCalled();
  });

  it("suppression chez Mux en échec : rien n'est confirmé (la réconciliation reprendra)", async () => {
    const { r, s } = service(
      repo({ applyEvent: vi.fn(async () => ({ outcome: "rejected" as const, videoId: "v", assetToDelete: "a", supersededAsset: null })) }),
      mux({ deleteAsset: vi.fn(async () => { throw new Error("down"); }) }),
    );
    await s.handleEvent({ eventId: "e", type: "asset_ready", videoId: "v", uploadId: null, assetId: "a", playbackId: "p", durationMs: 1 });
    expect(r.confirmDeleted).not.toHaveBeenCalled();
  });
});

describe("VID-07 — retrait et annulation", () => {
  it("retrait : base d'abord, puis annulation de l'envoi ou suppression de l'asset, puis confirmation", async () => {
    const rows = [
      { videoId: "a", uploadId: "up-a", assetId: null, previousStatus: "uploading" as const },
      { videoId: "b", uploadId: "up-b", assetId: "as-b", previousStatus: "ready" as const },
    ];
    const getUpload = vi.fn<MuxApi["getUpload"]>().mockResolvedValueOnce({ status: "waiting", assetId: null })
      .mockResolvedValueOnce({ status: "cancelled", assetId: null });
    const { r, m, s } = service(repo({ requestRemoval: vi.fn(async () => ({ refused: false, rows })) }), mux({ getUpload }));
    await expect(s.removeVideo({ ownerId: "o", memorialId: "m", draftVideoId: "v-a" })).resolves.toBe("removed");
    expect(m.cancelUpload).toHaveBeenCalledWith("up-a");
    expect(m.deleteAsset).toHaveBeenCalledWith("as-b");
    expect(r.confirmDeleted).toHaveBeenCalledWith("a");
    expect(r.confirmDeleted).toHaveBeenCalledWith("b");
  });

  it("retrait : asset impossible à supprimer → pending_cleanup, non confirmé", async () => {
    const { r, s } = service(
      repo({ requestRemoval: vi.fn(async () => ({ refused: false, rows: [{ videoId: "b", uploadId: null, assetId: "as-b", previousStatus: "ready" as const }] })) }),
      mux({ deleteAsset: vi.fn(async () => { throw new Error("down"); }) }),
    );
    await expect(s.removeVideo({ ownerId: "o", memorialId: "m", draftVideoId: "v-a" })).resolves.toBe("pending_cleanup");
    expect(r.confirmDeleted).not.toHaveBeenCalled();
  });

  it("retrait refusé par la base (autre famille) : Mux n'est pas touché", async () => {
    const { m, s } = service(repo({ requestRemoval: vi.fn(async () => ({ refused: true, rows: [] })) }));
    await expect(s.removeVideo({ ownerId: "x", memorialId: "m", draftVideoId: "v-a" })).resolves.toBe("refused");
    expect(m.deleteAsset).not.toHaveBeenCalled();
    expect(m.cancelUpload).not.toHaveBeenCalled();
  });

  it("retries removal when the upload disappeared and the asset inventory is temporarily unavailable", async () => {
    const getUpload = vi.fn<MuxApi["getUpload"]>().mockRejectedValue(new MuxApiError("get_upload", 404));
    const listAssetsFromUpload = vi.fn<CleanupMux["listAssetsFromUpload"]>()
      .mockRejectedValueOnce(new Error("provider unavailable")).mockResolvedValueOnce(["late-asset"]);
    const { r, m, s } = service(repo(), mux({ getUpload, listAssetsFromUpload }));
    const candidate = { ...row({ status: "deletion_requested", assetId: null }), memorialId: "m" };
    await expect(s.reconcileOne(candidate)).rejects.toThrow("provider unavailable");
    expect(r.confirmDeleted).not.toHaveBeenCalled();
    await expect(s.reconcileOne(candidate)).resolves.toBe("applied");
    expect(m.deleteAsset).toHaveBeenCalledWith("late-asset");
    expect(r.confirmDeleted).toHaveBeenCalledWith(candidate.videoId);
  });

  it("annulation : la base d'abord, puis l'envoi chez Mux", async () => {
    const { m, s } = service();
    await expect(s.cancelUpload({ ownerId: "o", memorialId: "m", videoId: "vid-1" })).resolves.toBe("cancelled");
    expect(m.cancelUpload).toHaveBeenCalledWith("up-1");
  });
});

describe("VID-07 — reconnexion et lecture privée", () => {
  it("seule une vidéo prête reçoit une lecture signée ; aucune donnée Mux interne n'est exposée", async () => {
    const rows = [row({}), row({ videoId: "vid-2", draftVideoId: "v-b", status: "processing", verifiedDurationMs: null, playbackId: null }), row({ videoId: "vid-3", draftVideoId: "v-c", status: "rejected", failureReason: "over_total_duration", playbackId: null })];
    const { s } = service(repo({ listForOwner: vi.fn(async () => rows) }));
    const views = await s.listForOwner({ ownerId: "o", memorialId: "m" });
    expect(views.map((v) => [v.draftVideoId, v.state, v.playback === null])).toEqual([["v-a", "ready", false], ["v-b", "processing", true], ["v-c", "failed", true]]);
    expect(views[0]).toMatchObject({ durationSeconds: 100.4, durationVerified: true });
    expect(views[2]!.failure).toBe("over_total_duration");
    expect(views[0]!.playback!.hlsUrl).toMatch(/^https:\/\/stream\.mux\.com\/pb-1\.m3u8\?token=/);
    const serialized = JSON.stringify(views);
    expect(serialized).not.toMatch(/up-1|as-1|PRIVATE KEY/);
  });
});

describe("VID-07 — réconciliation (notification manquée)", () => {
  it("traitement terminé chez Mux sans webhook : rejoue « asset prêt » avec un identifiant stable", async () => {
    const applyEvent = vi.fn(async () => ({ outcome: "accepted" as const, videoId: "vid-1", assetToDelete: null, supersededAsset: null }));
    const { s } = service(
      repo({ applyEvent, listToReconcile: vi.fn(async () => [{ videoId: "vid-1", memorialId: "m", status: "processing" as const, uploadId: "up-1", assetId: "as-1", uploadExpiresAt: null }]) }),
      mux({ getAsset: vi.fn(async () => ({ status: "ready" as const, durationMs: 12000, signedPlaybackId: "pb" })) }),
    );
    await expect(s.reconcile({ staleBefore: "2026-11-25T11:58:00.000Z" })).resolves.toEqual({ examined: 1, applied: 1 });
    expect(applyEvent).toHaveBeenCalledWith(expect.objectContaining({ eventId: "reconcile:vid-1:asset_ready", type: "asset_ready", durationMs: 12000, playbackId: "pb" }));
  });

  it("envoi expiré chez Mux : rejoue upload_expired ; suppression demandée : supprime puis confirme", async () => {
    const applyEvent = vi.fn(async () => ({ outcome: "applied" as const, videoId: "x", assetToDelete: null, supersededAsset: null }));
    const r = repo({
      applyEvent,
      listToReconcile: vi.fn(async () => [
        { videoId: "u", memorialId: "m", status: "uploading" as const, uploadId: "up-u", assetId: null, uploadExpiresAt: "2026-11-25T10:00:00.000Z" },
        { videoId: "d", memorialId: "m", status: "deletion_requested" as const, uploadId: "up-d", assetId: "as-d", uploadExpiresAt: null },
      ]),
    });
    const m = mux({ getUpload: vi.fn(async () => ({ status: "timed_out" as const, assetId: null })) });
    const { s } = service(r, m);
    await expect(s.reconcile({ staleBefore: "2026-11-25T11:58:00.000Z" })).resolves.toEqual({ examined: 2, applied: 2 });
    expect(applyEvent).toHaveBeenCalledWith(expect.objectContaining({ eventId: "reconcile:u:upload_timed_out", type: "upload_expired" }));
    expect(m.deleteAsset).toHaveBeenCalledWith("as-d");
    expect(r.confirmDeleted).toHaveBeenCalledWith("d");
  });

  it("Mux indisponible : rien n'est perdu, la ligne reste à réconcilier", async () => {
    const { r, s } = service(
      repo({ listToReconcile: vi.fn(async () => [{ videoId: "p", memorialId: "m", status: "processing" as const, uploadId: "up", assetId: "as", uploadExpiresAt: null }]) }),
      mux({ getAsset: vi.fn(async () => { throw new Error("down"); }) }),
    );
    await expect(s.reconcile({ staleBefore: "2026-11-25T11:58:00.000Z" })).resolves.toEqual({ examined: 1, applied: 0 });
    expect(r.applyEvent).not.toHaveBeenCalled();
  });

  it("à l'ouverture de l'étape : seules les vidéos de cet hommage en attente depuis plus de 2 minutes sont réinterrogées", async () => {
    const rows = [
      row({ videoId: "old", status: "processing", updatedAt: "2026-11-25T11:50:00.000Z" }),
      row({ videoId: "fresh", status: "processing", updatedAt: "2026-11-25T11:59:30.000Z" }),
      row({ videoId: "done", status: "ready", updatedAt: "2026-11-25T10:00:00.000Z" }),
    ];
    const getAsset = vi.fn(async () => ({ status: "preparing" as const, durationMs: null, signedPlaybackId: null }));
    const { s } = service(repo({ listForOwner: vi.fn(async () => rows) }), mux({ getAsset }));
    await s.refreshForOwner({ ownerId: "o", memorialId: "m" });
    expect(getAsset).toHaveBeenCalledTimes(1);
  });
});

describe("10-B3-C+D-R1 — adresse d'envoi terminale sans asset : preuve avant libération", () => {
  const terminal = (status: "cancelled" | "errored" | "rejected") =>
    ({ videoId: `t-${status}`, memorialId: "m", status, uploadId: "up-t", assetId: null, uploadExpiresAt: "2026-11-25T10:00:00.000Z" });
  const staleBefore = "2026-11-25T11:58:00.000Z";

  it("envoi expiré chez Mux, aucun asset : la suppression n'est confirmée qu'après lecture de l'état", async () => {
    const r = repo({ listToReconcile: vi.fn(async () => [terminal("cancelled")]) });
    const m = mux({ getUpload: vi.fn(async () => ({ status: "timed_out" as const, assetId: null })) });
    const { s } = service(r, m);
    await expect(s.reconcile({ staleBefore })).resolves.toEqual({ examined: 1, applied: 1 });
    expect(m.getUpload).toHaveBeenCalledWith("up-t");
    expect(m.deleteAsset).not.toHaveBeenCalled();
    expect(r.confirmDeleted).toHaveBeenCalledWith("t-cancelled");
  });

  it("envoi encore ouvert (annulation locale, échec fournisseur) : annulé chez Mux, revérifié, puis confirmé", async () => {
    const getUpload = vi.fn()
      .mockResolvedValueOnce({ status: "waiting" as const, assetId: null })
      .mockResolvedValueOnce({ status: "cancelled" as const, assetId: null });
    const r = repo({ listToReconcile: vi.fn(async () => [terminal("errored")]) });
    const m = mux({ getUpload });
    const { s } = service(r, m);
    await s.reconcile({ staleBefore });
    expect(m.cancelUpload).toHaveBeenCalledWith("up-t");
    expect(getUpload).toHaveBeenCalledTimes(2);
    expect(r.confirmDeleted).toHaveBeenCalledWith("t-errored");
  });

  it("annulation non effective chez Mux (toujours en attente) ou état inconnu : RIEN n'est confirmé", async () => {
    for (const status of ["waiting", "unknown"] as const) {
      const r = repo({ listToReconcile: vi.fn(async () => [terminal("cancelled")]) });
      const { s } = service(r, mux({ getUpload: vi.fn(async () => ({ status, assetId: null })) }));
      await expect(s.reconcile({ staleBefore })).resolves.toEqual({ examined: 1, applied: 0 });
      expect(r.confirmDeleted).not.toHaveBeenCalled();
    }
  });

  it("asset créé par l'envoi après la clôture locale : supprimé chez Mux avant toute confirmation", async () => {
    const r = repo({ listToReconcile: vi.fn(async () => [terminal("rejected")]) });
    const m = mux({ getUpload: vi.fn(async () => ({ status: "asset_created" as const, assetId: "as-late" })) });
    const { s } = service(r, m);
    await s.reconcile({ staleBefore });
    expect(m.deleteAsset).toHaveBeenCalledWith("as-late");
    expect(r.confirmDeleted).toHaveBeenCalledWith("t-rejected");
  });

  it("envoi inconnu de Mux : recherche des assets issus de l'envoi, suppression, puis confirmation", async () => {
    const r = repo({ listToReconcile: vi.fn(async () => [terminal("cancelled")]) });
    const m = mux({
      getUpload: vi.fn(async () => { throw new MuxApiError("getUpload", 404); }),
      listAssetsFromUpload: vi.fn(async () => ["as-x"]),
    });
    const { s } = service(r, m);
    await s.reconcile({ staleBefore });
    expect(m.listAssetsFromUpload).toHaveBeenCalledWith("up-t");
    expect(m.deleteAsset).toHaveBeenCalledWith("as-x");
    expect(r.confirmDeleted).toHaveBeenCalledWith("t-cancelled");
  });

  it("Mux indisponible : aucune confirmation, la ligne reste à réconcilier", async () => {
    const r = repo({ listToReconcile: vi.fn(async () => [terminal("cancelled")]) });
    const { s } = service(r, mux({ getUpload: vi.fn(async () => { throw new Error("down"); }) }));
    await expect(s.reconcile({ staleBefore })).resolves.toEqual({ examined: 1, applied: 0 });
    expect(r.confirmDeleted).not.toHaveBeenCalled();
  });
});

describe("10-B3-C+D-R2 — création ambiguë : rapprochement par passthrough avant toute libération", () => {
  const ambiguous = (over: Record<string, unknown> = {}) =>
    ({ videoId: "amb-1", memorialId: "m", status: "errored" as const, uploadId: null, assetId: null, uploadExpiresAt: null, attempts: 0, holder: "h-1", ...over });
  const page = (rows: { uploadId: string; videoId: string | null }[]) => vi.fn(async () => rows);

  it("hors bail (liste historique, aucun détenteur) : aucun appel Mux, aucune preuve", async () => {
    const { r, m, s } = service(repo({ listToReconcile: vi.fn(async () => [ambiguous({ holder: undefined })]) }));
    await expect(s.reconcile({ staleBefore: "2026-11-25T11:58:00.000Z" })).resolves.toEqual({ examined: 1, applied: 0 });
    expect(m.listDirectUploads).not.toHaveBeenCalled();
    expect(r.confirmAbsent).not.toHaveBeenCalled();
    expect(r.confirmDeleted).not.toHaveBeenCalled();
  });

  it("inventaire complet, aucun envoi pour cette ligne (ressources étrangères ignorées) : preuve d'absence", async () => {
    const m = mux({ listDirectUploads: page([{ uploadId: "up-other", videoId: "another-row" }, { uploadId: "up-x", videoId: null }]) });
    const { r, s } = service(repo(), m);
    await expect(s.reconcileOne(ambiguous())).resolves.toBe("applied");
    expect(r.confirmAbsent).toHaveBeenCalledWith({ holder: "h-1", videoId: "amb-1" });
    expect(m.cancelUpload).not.toHaveBeenCalled();
    expect(m.deleteAsset).not.toHaveBeenCalled();
    expect(r.recordUpload).not.toHaveBeenCalled();
  });

  it("réservation retirée et marquée supprimée SANS vérification : rapprochée comme les autres", async () => {
    const m = mux({ listDirectUploads: page([]) });
    const { r, s } = service(repo(), m);
    await expect(s.reconcileOne(ambiguous({ status: "deleted" }))).resolves.toBe("applied");
    expect(m.listDirectUploads).toHaveBeenCalled();
    expect(r.confirmAbsent).toHaveBeenCalledWith({ holder: "h-1", videoId: "amb-1" });
  });

  it("inventaire incomplet (plusieurs pages) : point de contrôle sauvegardé, RIEN n'est confirmé", async () => {
    let n = 0;
    const full = vi.fn(async () => Array.from({ length: 100 }, () => ({ uploadId: `up-${(n += 1)}`, videoId: "foreign" })));
    const { r, s } = service(repo(), mux({ listDirectUploads: full }));
    await expect(s.reconcileOne(ambiguous())).resolves.toBe("waiting");
    expect(r.saveMuxScan).toHaveBeenCalledWith(expect.objectContaining({ holder: "h-1", videoId: "amb-1", checkpoint: expect.objectContaining({ page: 4 }) }));
    expect(r.confirmAbsent).not.toHaveBeenCalled();
  });

  it("envoi retrouvé et encore ouvert : vérifié, inscrit, annulé chez Mux, relu, puis confirmé", async () => {
    const getUpload = vi.fn()
      .mockResolvedValueOnce({ status: "waiting" as const, assetId: null })
      .mockResolvedValueOnce({ status: "cancelled" as const, assetId: null });
    const m = mux({
      listDirectUploads: page([{ uploadId: "up-amb", videoId: "amb-1" }]),
      getDeletionUpload: vi.fn(async () => ({ status: "waiting" as const, assetId: null, videoId: "amb-1" })),
      getUpload,
    });
    const { r, s } = service(repo(), m);
    await expect(s.reconcileOne(ambiguous())).resolves.toBe("applied");
    expect(r.recordUpload).toHaveBeenCalledWith({ holder: "h-1", videoId: "amb-1", uploadId: "up-amb" });
    expect(m.cancelUpload).toHaveBeenCalledWith("up-amb");
    expect(r.confirmDeleted).toHaveBeenCalledWith("amb-1");
    expect(r.confirmAbsent).not.toHaveBeenCalled();
  });

  it("envoi retrouvé, déjà expiré sans asset : inscrit puis confirmé, sans annulation ni suppression", async () => {
    const m = mux({
      listDirectUploads: page([{ uploadId: "up-amb", videoId: "amb-1" }]),
      getDeletionUpload: vi.fn(async () => ({ status: "timed_out" as const, assetId: null, videoId: "amb-1" })),
      getUpload: vi.fn(async () => ({ status: "timed_out" as const, assetId: null })),
    });
    const { r, s } = service(repo(), m);
    await expect(s.reconcileOne(ambiguous())).resolves.toBe("applied");
    expect(r.recordUpload).toHaveBeenCalledWith({ holder: "h-1", videoId: "amb-1", uploadId: "up-amb" });
    expect(m.cancelUpload).not.toHaveBeenCalled();
    expect(m.deleteAsset).not.toHaveBeenCalled();
    expect(r.confirmDeleted).toHaveBeenCalledWith("amb-1");
  });

  it("asset né de l'envoi retrouvé : supprimé chez Mux avant la confirmation", async () => {
    const m = mux({
      listDirectUploads: page([{ uploadId: "up-amb", videoId: "amb-1" }]),
      getDeletionUpload: vi.fn(async () => ({ status: "asset_created" as const, assetId: "as-amb", videoId: "amb-1" })),
      listAssetsFromUpload: vi.fn(async () => ["as-amb"]),
      getUpload: vi.fn(async () => ({ status: "asset_created" as const, assetId: "as-amb" })),
    });
    const { r, s } = service(repo(), m);
    await s.reconcileOne(ambiguous({ status: "cancelled" }));
    expect(m.deleteAsset).toHaveBeenCalledWith("as-amb");
    expect(r.confirmDeleted).toHaveBeenCalledWith("amb-1");
  });

  it("correspondance douteuse (passthrough relu différent, envoi disparu entre-temps) : rien n'est inscrit ni supprimé", async () => {
    for (const reread of [{ status: "waiting" as const, assetId: null, videoId: "someone-else" }, null]) {
      const m = mux({ listDirectUploads: page([{ uploadId: "up-amb", videoId: "amb-1" }]), getDeletionUpload: vi.fn(async () => reread) });
      const { r, s } = service(repo(), m);
      await expect(s.reconcileOne(ambiguous())).resolves.toBe("waiting");
      expect(r.recordUpload).not.toHaveBeenCalled();
      expect(r.confirmAbsent).not.toHaveBeenCalled();
      expect(m.cancelUpload).not.toHaveBeenCalled();
      expect(m.deleteAsset).not.toHaveBeenCalled();
    }
  });

  it("deux envois portent le même passthrough : correspondance ambiguë, état incertain conservé", async () => {
    const m = mux({ listDirectUploads: page([{ uploadId: "up-a", videoId: "amb-1" }, { uploadId: "up-b", videoId: "amb-1" }]) });
    const { r, s } = service(repo(), m);
    await expect(s.reconcileOne(ambiguous())).resolves.toBe("waiting");
    expect(r.confirmAbsent).not.toHaveBeenCalled();
    expect(r.recordUpload).not.toHaveBeenCalled();
  });

  it("média encore référencé : un asset de l'envoi connu d'HERITAGE bloque tout (aucune inscription, aucune suppression)", async () => {
    const m = mux({
      listDirectUploads: page([{ uploadId: "up-amb", videoId: "amb-1" }]),
      getDeletionUpload: vi.fn(async () => ({ status: "asset_created" as const, assetId: "as-used", videoId: "amb-1" })),
      listAssetsFromUpload: vi.fn(async () => ["as-used"]),
    });
    const { r, s } = service(repo({ knownAssets: vi.fn(async () => new Set(["as-used"])) }), m);
    await expect(s.reconcileOne(ambiguous())).resolves.toBe("waiting");
    expect(r.recordUpload).not.toHaveBeenCalled();
    expect(m.deleteAsset).not.toHaveBeenCalled();
  });

  it("la base refuse (bail perdu, hommage clos, ligne plus ambiguë, envoi déjà connu) : aucune action chez Mux", async () => {
    for (const outcome of ["not_claimed", "closed", "not_ambiguous"] as const) {
      const m = mux({ listDirectUploads: page([]) });
      const { r, s } = service(repo({ readMuxScan: vi.fn(async () => ({ outcome, checkpoint: null })) }), m);
      await expect(s.reconcileOne(ambiguous())).resolves.toBe("waiting");
      expect(m.listDirectUploads).not.toHaveBeenCalled();
      expect(r.confirmAbsent).not.toHaveBeenCalled();
    }
    const m = mux({
      listDirectUploads: page([{ uploadId: "up-amb", videoId: "amb-1" }]),
      getDeletionUpload: vi.fn(async () => ({ status: "waiting" as const, assetId: null, videoId: "amb-1" })),
    });
    const { r, s } = service(repo({ recordUpload: vi.fn(async () => "conflict" as const) }), m);
    await expect(s.reconcileOne(ambiguous())).resolves.toBe("waiting");
    expect(m.cancelUpload).not.toHaveBeenCalled();
    expect(r.confirmDeleted).not.toHaveBeenCalled();
  });

  it("Mux indisponible pendant l'inventaire : l'erreur remonte, rien n'est confirmé", async () => {
    const { r, s } = service(repo(), mux({ listDirectUploads: vi.fn(async () => { throw new MuxApiError("list_uploads", 503); }) }));
    await expect(s.reconcileOne(ambiguous())).rejects.toBeInstanceOf(MuxApiError);
    expect(r.confirmAbsent).not.toHaveBeenCalled();
  });

  it("retrait d'une vidéo dont la création est ambiguë : jamais confirmé sur place, laissé à la réconciliation", async () => {
    const r = repo({ requestRemoval: vi.fn(async () => ({ refused: false, rows: [{ videoId: "amb-1", uploadId: null, assetId: null, previousStatus: "reserved" as const }] })) });
    const { m, s } = service(r);
    await expect(s.removeVideo({ ownerId: "o", memorialId: "m", draftVideoId: "v-a" })).resolves.toBe("pending_cleanup");
    expect(r.confirmDeleted).not.toHaveBeenCalled();
    expect(m.listDirectUploads).not.toHaveBeenCalled();
  });
});

describe("VID-09 — remplacement d'une vidéo publiée", () => {
  it("remplaçante acceptée alors que l'ancienne est publiée : la base la garde (aucun asset rendu), rien n'est supprimé chez Mux", async () => {
    const { m, s } = service(repo({ applyEvent: vi.fn(async () => ({ outcome: "accepted" as const, videoId: "new", assetToDelete: null, supersededAsset: null })) }));
    await s.handleEvent({ eventId: "e", type: "asset_ready", videoId: "new", uploadId: null, assetId: "as-new", playbackId: "pb", durationMs: 1000 });
    expect(m.deleteAsset).not.toHaveBeenCalled();
  });

  it("la famille voit l'ancienne version comme « remplacée » (encore publique), sans lecture, et la nouvelle comme sa version", async () => {
    const rows = [row({ videoId: "old", status: "superseded" }), row({ videoId: "new" })];
    const { s } = service(repo({ listForOwner: vi.fn(async () => rows) }));
    const views = await s.listForOwner({ ownerId: "o", memorialId: "m" });
    expect(views.map((v) => [v.videoId, v.state])).toEqual([["old", "replaced"], ["new", "ready"]]);
    expect(views[0]!.playback).toBeNull();
    expect(views[1]!.playback).not.toBeNull();
  });

  it("libération après republication : asset supprimé chez Mux, puis suppression confirmée ; un échec Mux laisse la ligne à la réconciliation", async () => {
    const releaseSuperseded = vi.fn(async () => [
      { videoId: "old-1", uploadId: null, assetId: "as-1", previousStatus: "superseded" as const },
      { videoId: "old-2", uploadId: null, assetId: "as-2", previousStatus: "superseded" as const },
    ]);
    const deleteAsset = vi.fn(async (id: string) => {
      if (id === "as-2") throw new Error("Mux down");
    });
    const { r, s } = service(repo({ releaseSuperseded }), mux({ deleteAsset }));
    await expect(s.releaseSuperseded("m")).resolves.toBe(2);
    expect(releaseSuperseded).toHaveBeenCalledWith({ memorialId: "m", limit: 50 });
    expect(r.confirmDeleted).toHaveBeenCalledTimes(1);
    expect(r.confirmDeleted).toHaveBeenCalledWith("old-1");
  });

  it("à l'ouverture de A16 : les anciennes versions inutiles de CET hommage sont libérées d'abord ; un échec ne bloque pas la famille", async () => {
    const releaseSuperseded = vi.fn(async () => Promise.reject(new Error("db")));
    const { s } = service(repo({ releaseSuperseded }));
    await expect(s.refreshForOwner({ ownerId: "o", memorialId: "m" })).resolves.toBe(0);
    expect(releaseSuperseded).toHaveBeenCalledWith({ memorialId: "m", limit: 50 });
  });
});

describe("VID-10 — origine de l'envoi", () => {
  it("l'origine validée par l'action est transmise à Mux ; à défaut, celle du site", async () => {
    const { m, s } = service();
    await s.requestUpload({ ownerId: "o", memorialId: "m", draftVideoId: "v-a", declaredDurationSeconds: 10, corsOrigin: "https://abc--hommages.netlify.app" });
    expect(m.createDirectUpload).toHaveBeenLastCalledWith({ videoId: "vid-1", corsOrigin: "https://abc--hommages.netlify.app", mp4Fallback: false });
    await s.requestUpload({ ownerId: "o", memorialId: "m", draftVideoId: "v-a", declaredDurationSeconds: 10 });
    expect(m.createDirectUpload).toHaveBeenLastCalledWith({ videoId: "vid-1", corsOrigin: "https://heritage.example", mp4Fallback: false });
  });
});
