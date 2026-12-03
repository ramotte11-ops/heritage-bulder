import { createHash } from "node:crypto";
import type { MuxApi, MuxDeletionInventory } from "@/lib/memorial/video/hosting/mux-api";
import type { DeletionVideoPurgeResult, DeletionVideoReference } from "./memorial-deletion-purge";

type VideoPurgeApi = Pick<MuxApi, "cancelUpload" | "deleteAsset"> & MuxDeletionInventory;
type UploadRow = Awaited<ReturnType<VideoPurgeApi["listDirectUploads"]>>[number];
type Match = { videoId: string; uploadId: string };
type CheckIdentity = (videoId: string, uploadId: string | null, assetId: string | null) => Promise<boolean>;

export type MuxPurgeCheckpoint = {
  page: number;
  first: string;
  boundary: string;
  digest: string;
  matches: Match[];
  previousDigest: string | null;
};

const pageSize = 100;
const pageBudget = 4;
const assetBudget = 8;
const digestPattern = /^[a-f0-9]{64}$/u;
const providerIdPattern = /^[a-zA-Z0-9_-]{1,200}$/u;

function suppliedCheckpoint(value: unknown): MuxPurgeCheckpoint | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object") throw new Error("Invalid Mux inventory checkpoint");
  const c = value as MuxPurgeCheckpoint;
  if (!Number.isSafeInteger(c.page) || c.page < 0 ||
      typeof c.first !== "string" || typeof c.boundary !== "string" || typeof c.digest !== "string" ||
      (c.page > 0 && ![c.first, c.boundary, c.digest].every((hash) => digestPattern.test(hash))) ||
      (c.previousDigest !== null && (typeof c.previousDigest !== "string" || !digestPattern.test(c.previousDigest))) ||
      !Array.isArray(c.matches) || c.matches.length > 4 ||
      c.matches.some((match) => !match || typeof match.videoId !== "string" || !providerIdPattern.test(match.uploadId))) {
    throw new Error("Invalid Mux inventory checkpoint");
  }
  return c;
}

function fingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function freshScan(previousDigest: string | null = null): MuxPurgeCheckpoint {
  return { page: 0, first: "", boundary: "", digest: "", matches: [], previousDigest };
}

export type Inventory = { complete: true; matches: Match[] } |
  { complete: false; checkpoint: MuxPurgeCheckpoint | null };

/**
 * Inventaire des envois Mux par passthrough (identifiant de ligne). Aussi
 * réutilisé, tel quel, par la réconciliation des créations ambiguës d'un
 * hommage actif (10-B3-C+D-R2) : lecture seule, aucune suppression ici.
 */
export async function findUnknownUploads(mux: Pick<MuxDeletionInventory, "listDirectUploads">, unknown: ReadonlySet<string>, saved: unknown): Promise<Inventory> {
  const checkpoint = suppliedCheckpoint(saved);
  const scan = checkpoint ? { ...checkpoint, matches: [...checkpoint.matches] } : freshScan();
  if (scan.matches.some(({ videoId }) => !unknown.has(videoId))) return { complete: false, checkpoint: null };
  let calls = 0;
  async function list(page: number) {
    calls += 1;
    const rows = await mux.listDirectUploads({ page, limit: pageSize });
    if (rows.length > pageSize || rows.some(({ uploadId }) => !providerIdPattern.test(uploadId)) ||
        new Set(rows.map(({ uploadId }) => uploadId)).size !== rows.length) {
      throw new Error("Invalid Mux inventory page");
    }
    return rows;
  }

  const first = await list(1);
  const head = fingerprint(first);
  if (scan.page > 0 && (head !== scan.first ||
      (scan.page > 1 && fingerprint(await list(scan.page)) !== scan.boundary))) {
    return { complete: false, checkpoint: null };
  }
  scan.first = head;
  do {
    scan.page += 1;
    const rows = scan.page === 1 ? first : await list(scan.page);
    if (!addMatches(scan.matches, rows, unknown)) return { complete: false, checkpoint: null };
    scan.boundary = fingerprint(rows);
    scan.digest = fingerprint([scan.digest, scan.boundary]);
    if (rows.length < pageSize) {
      // The provider exposes mutable offsets. Require two complete matching
      // walks whenever any page beyond the first was needed.
      if ((scan.page > 1 || scan.previousDigest) && scan.previousDigest !== scan.digest) {
        return { complete: false, checkpoint: freshScan(scan.digest) };
      }
      return { complete: true, matches: scan.matches };
    }
  } while (calls < pageBudget);

  return { complete: false, checkpoint: scan };
}

function addMatches(matches: Match[], rows: UploadRow[], unknown: ReadonlySet<string>): boolean {
  for (const { uploadId, videoId } of rows) {
    if (videoId === null || !unknown.has(videoId)) continue;
    const previous = matches.find((entry) => entry.videoId === videoId || entry.uploadId === uploadId);
    if (previous && (previous.videoId !== videoId || previous.uploadId !== uploadId)) return false;
    if (!previous) matches.push({ uploadId, videoId });
  }
  return true;
}

export async function clearDeletedMemorialVideos(
  mux: VideoPurgeApi, references: readonly DeletionVideoReference[],
  { checkpoint: saved, checkIdentity }: { checkpoint: unknown; checkIdentity: CheckIdentity },
): Promise<{ result: DeletionVideoPurgeResult; checkpoint: MuxPurgeCheckpoint | null }> {
  const unknown = new Set(references.filter((ref) => ref.upload_id === null && ref.asset_id === null).map((ref) => ref.id));
  const inventory = unknown.size === 0 ? { complete: true as const, matches: [] } :
    await findUnknownUploads(mux, unknown, saved);
  if (!inventory.complete) return { result: "mux_inventory_incomplete", checkpoint: inventory.checkpoint };

  const result = await clearVerifiedVideos(mux, references, inventory.matches, checkIdentity);
  return { result, checkpoint: null };
}

async function clearVerifiedVideos(
  mux: VideoPurgeApi, references: readonly DeletionVideoReference[], matches: readonly Match[],
  checkIdentity: CheckIdentity,
): Promise<DeletionVideoPurgeResult> {
  const ownersByAsset = new Map<string, string>();
  const ownersByUpload = new Map<string, string>();
  for (const ref of references) {
    if (ref.asset_id && !rememberIdentity(ownersByAsset, ref.asset_id, ref.id) ||
        ref.upload_id && !rememberIdentity(ownersByUpload, ref.upload_id, ref.id)) return "mux_inventory_incomplete";
  }
  for (const match of matches) {
    if (!rememberIdentity(ownersByUpload, match.uploadId, match.videoId)) return "mux_inventory_incomplete";
  }

  let removed = 0;
  let deliveriesClosed = true;
  for (const ref of references) {
    const uploadId = ref.upload_id ?? matches.find((match) => match.videoId === ref.id)?.uploadId;
    const assets = new Set(ref.asset_id ? [ref.asset_id] : []);
    let uploadVerified = false;
    if (uploadId) {
      let upload = await mux.getDeletionUpload(uploadId);
      if (upload && upload.videoId !== ref.id) return "mux_inventory_incomplete";
      if (!upload && ref.upload_id === null) return "mux_inventory_incomplete";
      uploadVerified = upload !== null;
      if (upload?.status === "waiting") {
        if (!await checkIdentity(ref.id, uploadId, null)) return "mux_inventory_incomplete";
        await mux.cancelUpload(uploadId);
        upload = await mux.getDeletionUpload(uploadId);
        if (upload && upload.videoId !== ref.id) return "mux_inventory_incomplete";
      }
      const related = await mux.listAssetsFromUpload(uploadId);
      if (related.length >= pageSize) return "mux_inventory_incomplete";
      for (const id of related) assets.add(id);
      if (upload?.assetId) assets.add(upload.assetId);
      if (upload?.status === "unknown" || upload?.status === "waiting" ||
          (upload?.status === "asset_created" && !upload.assetId && related.length === 0)) deliveriesClosed = false;
    }

    const verified: string[] = [];
    for (const id of assets) {
      if (!rememberIdentity(ownersByAsset, id, ref.id)) return "mux_inventory_incomplete";
      const asset = await mux.getDeletionAsset(id);
      if (!asset) continue;
      if ((asset.videoId !== null && asset.videoId !== ref.id) ||
          (asset.uploadId !== null && uploadId !== undefined && asset.uploadId !== uploadId) ||
          (asset.videoId !== ref.id && !(uploadVerified && asset.uploadId === uploadId))) {
        return "mux_inventory_incomplete";
      }
      verified.push(id);
    }
    for (const id of verified) {
      if (removed >= assetBudget) return "mux_pending";
      if (!await checkIdentity(ref.id, uploadId ?? null, id)) return "mux_inventory_incomplete";
      await mux.deleteAsset(id);
      removed += 1;
      if (await mux.getDeletionAsset(id) !== null) deliveriesClosed = false;
    }
  }
  return deliveriesClosed ? "clear" : "mux_pending";
}

function rememberIdentity(owners: Map<string, string>, providerId: string, videoId: string) {
  const previous = owners.get(providerId);
  if (!providerIdPattern.test(providerId) || (previous !== undefined && previous !== videoId)) return false;
  owners.set(providerId, videoId);
  return true;
}
