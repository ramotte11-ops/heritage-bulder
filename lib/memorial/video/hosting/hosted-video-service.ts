import { findUnknownUploads } from "@/lib/owner/memorial-deletion-mux";
import type { ClaimedReconcileRow, HostedVideoRepository, HostedVideoRow, ReconcileRow, ReserveOutcome } from "./hosted-video-repository";
import { MuxApiError, type MuxApi, type MuxDeletionInventory } from "./mux-api";
import type { HostedVideoEventInput } from "./mux-webhook";
import { signedVideoPlayback, type SignedPlaybackKey } from "./mux-playback";

/**
 * SERVER ONLY. VID-07 — l'orchestration de l'hébergement : la base (RPC sous
 * verrou) décide, Mux exécute. Toutes les dépendances sont injectées : les
 * tests l'exercent entièrement avec des doubles, sans compte Mux.
 *
 * Trois états distincts, jamais confondus :
 *  1. téléversement (réservation, envoi direct navigateur → Mux) ;
 *  2. disponibilité technique (webhook « asset ready » + durée vérifiée) ;
 *  3. publication (copie publiée de l'hommage, offre complète) — hors de ce
 *     service : aucune vidéo n'est publiée à la fin d'un envoi.
 */

export interface HostedVideoServiceDeps {
  repository: HostedVideoRepository;
  mux: MuxApi & Pick<MuxDeletionInventory, "listAssetsFromUpload" | "listDirectUploads" | "getDeletionUpload">;
  playbackKey: SignedPlaybackKey;
  corsOrigin: string;
  /** Demander un MP4 720p à Mux (coût supplémentaire ; décision PO). */
  mp4Fallback: boolean;
  now: () => number;
}

export type UploadRequestResult =
  | { status: "granted"; videoId: string; uploadUrl: string; expiresAt: string }
  | { status: "refused"; reason: Exclude<ReserveOutcome, "reserved"> }
  | { status: "unavailable" };

export type { HostedVideoState, HostedVideoView } from "./hosted-video-types";
import type { HostedVideoState, HostedVideoView } from "./hosted-video-types";

const STATE: Record<HostedVideoRow["status"], HostedVideoState> = {
  reserved: "pending",
  uploading: "uploading",
  processing: "processing",
  ready: "ready",
  superseded: "replaced",
  rejected: "failed",
  errored: "failed",
  cancelled: "failed",
  deletion_requested: "removing",
  deleted: "removing",
};

export function createHostedVideoService(deps: HostedVideoServiceDeps) {
  function cancelOrdinaryUpload(videoId: string, uploadId: string) {
    return deps.repository.runOrdinaryCleanup(videoId, "mux-cancel-upload", uploadId, () => deps.mux.cancelUpload(uploadId));
  }

  function deleteOrdinaryAsset(videoId: string, assetId: string) {
    return deps.repository.runOrdinaryCleanup(videoId, "mux-delete-asset", assetId, () => deps.mux.deleteAsset(assetId));
  }

  async function retireVideoObject(row: { videoId: string; uploadId: string | null; assetId: string | null }): Promise<boolean> {
    // 10-B3-C+D-R2 : ni envoi ni asset connus = création possiblement ambiguë ;
    // rien n'est prouvé ici, la réconciliation la rapproche (resolveAmbiguousCreation).
    if (row.uploadId === null && row.assetId === null) return false;
    let assetId = row.assetId;
    if (row.uploadId !== null && assetId === null) {
      const uploadId = row.uploadId;
      try {
        let upload = await deps.mux.getUpload(uploadId);
        if (upload.status === "waiting") {
          if (!await cancelOrdinaryUpload(row.videoId, uploadId)) return false;
          upload = await deps.mux.getUpload(uploadId);
        }
        assetId = upload.assetId;
        if (upload.status === "waiting" || upload.status === "unknown" ||
            (upload.status === "asset_created" && assetId === null)) return false;
      } catch (error) {
        if (!(error instanceof MuxApiError) || error.httpStatus !== 404) throw error;
        const relatedAssets = await deps.mux.listAssetsFromUpload(row.uploadId);
        for (const relatedAsset of relatedAssets) {
          if (!await deleteOrdinaryAsset(row.videoId, relatedAsset)) return false;
        }
      }
    }
    if (assetId !== null) {
      return deleteOrdinaryAsset(row.videoId, assetId);
    }
    return true;
  }

  async function deleteAssetQuietly(videoId: string | null, assetId: string): Promise<boolean> {
    try {
      return videoId !== null && await deleteOrdinaryAsset(videoId, assetId);
    } catch {
      return false; // repris par la réconciliation
    }
  }

  async function cancelUploadQuietly(videoId: string, uploadId: string): Promise<void> {
    try {
      await cancelOrdinaryUpload(videoId, uploadId);
    } catch {
      // Repris par la réconciliation.
    }
  }

  async function handleEvent(event: HostedVideoEventInput) {
    const result = await deps.repository.applyEvent(event);
    if (result.assetToDelete !== null) {
      // La base garde l'état visible par la famille (refusée, en échec) ;
      // la confirmation note seulement que l'asset n'existe plus.
      const deleted = await deleteAssetQuietly(result.videoId, result.assetToDelete);
      if (deleted && result.videoId !== null) await deps.repository.confirmDeleted(result.videoId);
    }
    if (result.supersededAsset !== null) await deleteAssetQuietly(result.videoId, result.supersededAsset);
    return result;
  }

  /** Une ligne restée sans nouvelle : interroger Mux et rejouer la transition (identifiant d'événement stable). */
  /**
   * VID-08 — réconciliation d'UNE ligne, au résultat détaillé : `applied`
   * (une transition a été rejouée), `waiting` (rien de nouveau chez Mux). Les
   * erreurs (Mux, base) remontent : la réconciliation globale distingue une
   * limite de débit d'une panne passagère.
   */
  async function reconcileDetailed(row: ReconcileRow): Promise<"applied" | "waiting"> {
    const outcome = (applied: boolean) => (applied ? "applied" : "waiting");
    return outcome(await reconcileRowStrict(row));
  }

  async function reconcileRow(row: ReconcileRow): Promise<boolean> {
    try {
      return await reconcileRowStrict(row);
    } catch {
      // Mux indisponible : la ligne reste à réconcilier au prochain passage.
      return false;
    }
  }

  /**
   * 10-B3-C+D-R2 — création ambiguë (ligne terminale ou en suppression
   * demandée, sans envoi ni asset connus) : rapprochement chez Mux, sous le
   * bail de la réconciliation globale seulement.
   *  1. inventaire des envois par passthrough (PR #154, reprise par point de
   *     contrôle, double parcours) ; incomplet ou ambigu → rien n'est prouvé ;
   *  2. aucun envoi pour cette ligne dans un inventaire COMPLET → preuve
   *     d'absence (confirm_memorial_video_absent_v1) ;
   *  3. un envoi trouvé : relu chez Mux (passthrough identique), ses assets
   *     ne doivent être connus d'AUCUNE ligne HERITAGE, puis il est inscrit
   *     sur la ligne et suit le chemin ordinaire (annulation, suppression de
   *     l'asset, confirmation). Toute incohérence → l'état incertain reste.
   * Renvoie `true` si un progrès a été enregistré.
   */
  async function resolveAmbiguousCreation(row: ReconcileRow & { holder?: string }): Promise<boolean> {
    const holder = row.holder;
    if (holder === undefined) return false; // hors bail : jamais de preuve
    const scan = await deps.repository.readMuxScan({ holder, videoId: row.videoId });
    if (scan.outcome !== "ambiguous") return false;
    const inventory = await findUnknownUploads(deps.mux, new Set([row.videoId]), scan.checkpoint);
    if (!inventory.complete) {
      await deps.repository.saveMuxScan({ holder, videoId: row.videoId, checkpoint: inventory.checkpoint });
      return false;
    }
    const matches = inventory.matches.filter((match) => match.videoId === row.videoId);
    if (matches.length === 0) return (await deps.repository.confirmAbsent({ holder, videoId: row.videoId })) === "confirmed";
    if (matches.length !== 1) return false;
    const uploadId = matches[0]!.uploadId;
    const upload = await deps.mux.getDeletionUpload(uploadId);
    if (upload === null || upload.videoId !== row.videoId) return false;
    const related = await deps.mux.listAssetsFromUpload(uploadId);
    const assets = [...new Set([...related, ...(upload.assetId === null ? [] : [upload.assetId])])];
    if (related.length >= 100 || (await deps.repository.knownAssets(assets)).size > 0) return false;
    if ((await deps.repository.recordUpload({ holder, videoId: row.videoId, uploadId })) !== "recorded") return false;
    if (await retireVideoObject({ videoId: row.videoId, uploadId, assetId: null })) await deps.repository.confirmDeleted(row.videoId);
    return true;
  }

  async function reconcileRowStrict(row: ReconcileRow | ClaimedReconcileRow): Promise<boolean> {
    const base = { videoId: row.videoId, uploadId: row.uploadId, assetId: row.assetId, playbackId: null, durationMs: null };
    {
      if ((row.status === "deletion_requested" || row.status === "rejected" || row.status === "errored" || row.status === "cancelled" || row.status === "deleted") &&
          row.uploadId === null && row.assetId === null) {
        return resolveAmbiguousCreation(row);
      }
      if (row.status === "deletion_requested" || row.status === "rejected" || row.status === "errored" || row.status === "cancelled") {
        if (!await retireVideoObject(row)) return false;
        await deps.repository.confirmDeleted(row.videoId);
        return true;
      }
      if (row.status === "processing" && row.assetId !== null) {
        const asset = await deps.mux.getAsset(row.assetId);
        if (asset === null) {
          await handleEvent({ ...base, eventId: `reconcile:${row.videoId}:asset_missing`, type: "asset_errored" });
          return true;
        }
        if (asset.status === "ready") {
          await handleEvent({ ...base, eventId: `reconcile:${row.videoId}:asset_ready`, type: "asset_ready", playbackId: asset.signedPlaybackId, durationMs: asset.durationMs });
          return true;
        }
        if (asset.status === "errored") {
          await handleEvent({ ...base, eventId: `reconcile:${row.videoId}:asset_errored`, type: "asset_errored" });
          return true;
        }
        return false;
      }
      if (row.uploadId !== null && (row.status === "uploading" || row.status === "processing")) {
        const upload = await deps.mux.getUpload(row.uploadId);
        if (upload.status === "asset_created" && upload.assetId !== null) {
          await handleEvent({ ...base, eventId: `reconcile:${row.videoId}:asset_created`, type: "upload_asset_created", assetId: upload.assetId });
          return true;
        }
        if (upload.status === "timed_out" || upload.status === "cancelled") {
          await handleEvent({ ...base, eventId: `reconcile:${row.videoId}:upload_${upload.status}`, type: upload.status === "timed_out" ? "upload_expired" : "upload_cancelled" });
          return true;
        }
        if (upload.status === "errored") {
          await handleEvent({ ...base, eventId: `reconcile:${row.videoId}:upload_errored`, type: "upload_errored" });
          return true;
        }
        return false;
      }
      if (row.status === "reserved" && row.uploadExpiresAt === null) {
        // Réservation dont l'adresse d'envoi n'a jamais été créée.
        await deps.repository.failUpload({ videoId: row.videoId, reason: "hosting_unavailable" });
        return true;
      }
    }
    return false;
  }

  /**
   * VID-09 — libère les anciennes versions gardées pour la page publique
   * dès qu'elles sont devenues inutiles (remplaçante publiée, ou créneau
   * retiré de la copie publiée) : la base décide sous verrou, puis l'asset
   * est supprimé chez Mux. Un échec de suppression est repris par la
   * réconciliation (la ligne est en suppression demandée). Renvoie le
   * nombre de versions libérées.
   */
  async function releaseSuperseded(memorialId: string | null, limit = 50): Promise<number> {
    const rows = await deps.repository.releaseSuperseded({ memorialId, limit });
    for (const row of rows) {
      if (await retireVideoObject(row).catch(() => false)) await deps.repository.confirmDeleted(row.videoId);
    }
    return rows.length;
  }

  return {
    /** VID-08 — une ligne, résultat détaillé, erreurs propagées (réconciliation globale). */
    reconcileOne: reconcileDetailed,
    releaseSuperseded,

    /** Réservation sous verrou, puis adresse d'envoi direct Mux, puis rattachement. */
    async requestUpload(input: {
      ownerId: string;
      memorialId: string;
      draftVideoId: string;
      declaredDurationSeconds: number | null;
      /** VID-10 — origine déjà validée par resolveUploadOrigin ; à défaut, celle du site. */
      corsOrigin?: string;
    }): Promise<UploadRequestResult> {
      const declared =
        input.declaredDurationSeconds === null || !Number.isFinite(input.declaredDurationSeconds) || input.declaredDurationSeconds <= 0
          ? null
          : Math.ceil(input.declaredDurationSeconds * 1000 - 1e-6);
      const reservation = await deps.repository.reserve({ ownerId: input.ownerId, memorialId: input.memorialId, draftVideoId: input.draftVideoId, declaredDurationMs: declared });
      if (reservation.outcome !== "reserved" || reservation.videoId === null) {
        return { status: "refused", reason: reservation.outcome === "reserved" ? "refused" : reservation.outcome };
      }
      const videoId = reservation.videoId;
      let upload;
      try {
        upload = await deps.mux.createDirectUpload({ videoId, corsOrigin: input.corsOrigin ?? deps.corsOrigin, mp4Fallback: deps.mp4Fallback });
      } catch {
        await deps.repository.failUpload({ videoId, reason: "hosting_unavailable" });
        return { status: "unavailable" };
      }
      const attached = await deps.repository.attachUpload({ videoId, uploadId: upload.uploadId, expiresAt: upload.expiresAt });
      if (attached !== "attached") {
        await cancelUploadQuietly(videoId, upload.uploadId);
        return { status: "unavailable" };
      }
      return { status: "granted", videoId, uploadUrl: upload.url, expiresAt: upload.expiresAt };
    },

    async cancelUpload(input: { ownerId: string; memorialId: string; videoId: string }): Promise<"cancelled" | "ignored" | "refused"> {
      const result = await deps.repository.cancelUpload(input);
      if (result.outcome === "cancelled" && result.uploadId !== null) await cancelUploadQuietly(input.videoId, result.uploadId);
      return result.outcome;
    },

    /**
     * Notification vérifiée (ou réconciliation) → base, puis nettoyage chez
     * Mux de ce que la base désigne : vidéo refusée, vidéo arrivée après
     * annulation, ancienne vidéo remplacée.
     */
    handleEvent,

    /** Retrait d'une vidéo. La base conserve les versions encore référencées. */
    async removeVideo(input: { ownerId: string; memorialId: string; draftVideoId: string }): Promise<"removed" | "pending_cleanup" | "refused"> {
      const removal = await deps.repository.requestRemoval(input);
      if (removal.refused) return "refused";
      let complete = true;
      for (const row of removal.rows) {
        const deleted = await retireVideoObject(row).catch(() => false);
        if (deleted) await deps.repository.confirmDeleted(row.videoId);
        else complete = false;
      }
      return complete ? "removed" : "pending_cleanup";
    },

    /** Reconnexion : les vidéos de l'hommage, avec une lecture signée pour celles qui sont prêtes. */
    async listForOwner(input: { ownerId: string; memorialId: string }): Promise<HostedVideoView[]> {
      const rows = await deps.repository.listForOwner(input);
      return rows.map((row) => {
        const duration = row.verifiedDurationMs ?? row.declaredDurationMs;
        return {
          videoId: row.videoId,
          draftVideoId: row.draftVideoId,
          state: STATE[row.status],
          durationSeconds: duration === null ? null : duration / 1000,
          durationVerified: row.verifiedDurationMs !== null,
          failure: (row.failureReason as HostedVideoView["failure"]) ?? null,
          uploadExpiresAt: row.uploadExpiresAt,
          playback:
            row.status === "ready" && row.playbackId !== null && row.verifiedDurationMs !== null
              ? signedVideoPlayback({ key: deps.playbackKey, playbackId: row.playbackId, durationMs: row.verifiedDurationMs, nowMs: deps.now(), mp4Available: deps.mp4Fallback })
              : null,
        };
      });
    },

    /**
     * Réconciliation (notification manquée) : interroge Mux pour les lignes
     * restées sans nouvelle et rejoue les MÊMES transitions, avec des
     * identifiants d'événement stables (idempotent si rejouée).
     */
    async reconcile(input: { staleBefore: string; limit?: number }): Promise<{ examined: number; applied: number }> {
      const rows = await deps.repository.listToReconcile({ staleBefore: input.staleBefore, limit: input.limit ?? 50 });
      let applied = 0;
      for (const row of rows) if (await reconcileRow(row)) applied += 1;
      return { examined: rows.length, applied };
    },

    /**
     * À l'ouverture de l'étape A16 : les vidéos de CET hommage restées sans
     * nouvelle depuis `staleMs` (2 min par défaut) sont réinterrogées chez
     * Mux, avant l'affichage. Une notification manquée ne bloque donc jamais
     * la famille.
     */
    async refreshForOwner(input: { ownerId: string; memorialId: string; staleMs?: number }): Promise<number> {
      // VID-09 — d'abord les anciennes versions devenues inutiles depuis une republication.
      await releaseSuperseded(input.memorialId).catch(() => 0);
      const rows = await deps.repository.listForOwner(input);
      const limit = deps.now() - (input.staleMs ?? 120_000);
      let applied = 0;
      for (const row of rows) {
        const stale = Date.parse(row.updatedAt) < limit;
        const pending = row.status === "reserved" || row.status === "uploading" || row.status === "processing";
        if (!stale || !pending) continue;
        if (await reconcileRow({ videoId: row.videoId, memorialId: input.memorialId, status: row.status, uploadId: row.uploadId, assetId: row.assetId, uploadExpiresAt: row.uploadExpiresAt })) {
          applied += 1;
        }
      }
      return applied;
    },
  };
}

export type HostedVideoService = ReturnType<typeof createHostedVideoService>;
