import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, randomBytes, sign, verify } from "node:crypto";

export const emptyDeletionDigest = "0".repeat(64);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const sha256 = /^[0-9a-f]{64}$/;

export interface DeletionReceipt {
  id: string;
  memorialId: string;
  slug: string | null;
  deletedAt: string;
  rank: number;
  previousDigest: string;
  videoRefs: Array<{ id: string; upload: string | null; asset: string | null }>;
}

export interface DeletionRegister {
  add(epoch: string, rank: number, envelope: string): Promise<void>;
  read(epoch: string, rank: number): Promise<string | null>;
}

export interface DeletionReceiptRepository {
  claim(epoch: string): Promise<(DeletionReceipt & { envelope: string | null }) | null>;
  seal(id: string, envelope: string): Promise<string>;
  finish(epoch: string, id: string, digest: string): Promise<boolean>;
}

export class DeletionReceiptConflict extends Error {}

export interface DeletionCut {
  epoch: string;
  rank: number;
  digest: string;
}

export function deletionUuid(value: unknown): value is string {
  return typeof value === "string" && uuid.test(value);
}

export function deletionKey(value: string | undefined): Buffer {
  if (!value || !sha256.test(value)) throw new Error("Deletion receipt key unavailable");
  return Buffer.from(value, "hex");
}

export function deletionDigest(envelope: string): string {
  return createHash("sha256").update(envelope, "utf8").digest("hex");
}

function receiptFields(value: unknown): DeletionReceipt {
  const r = value as DeletionReceipt | null;
  if (!r || !deletionUuid(r.id) || !deletionUuid(r.memorialId)
    || !(r.slug === null || (typeof r.slug === "string" && r.slug.length <= 512))
    || typeof r.deletedAt !== "string" || !Number.isFinite(Date.parse(r.deletedAt))
    || !Number.isSafeInteger(r.rank) || r.rank < 1 || typeof r.previousDigest !== "string"
    || !sha256.test(r.previousDigest) || !Array.isArray(r.videoRefs)) throw new Error("Invalid deletion receipt");
  const providerId = (id: unknown) => id === null || (typeof id === "string" && id.length > 0 && id.length <= 255);
  const videoRefs = r.videoRefs.map((entry) => {
    if (!entry || !deletionUuid(entry.id) || !providerId(entry.upload) || !providerId(entry.asset)) {
      throw new Error("Invalid video correlation");
    }
    return { id: entry.id, upload: entry.upload, asset: entry.asset };
  });
  return { id: r.id, memorialId: r.memorialId, slug: r.slug, deletedAt: r.deletedAt,
    rank: r.rank, previousDigest: r.previousDigest, videoRefs };
}

function receiptScope(epoch: string, rank: number): Buffer {
  if (!deletionUuid(epoch) || !Number.isSafeInteger(rank) || rank < 1) throw new Error("Invalid deletion receipt scope");
  return Buffer.from(`heritage:deletion:v1:${epoch}:${rank}`);
}

export function sealDeletionReceipt(key: Buffer, epoch: string, receipt: DeletionReceipt): string {
  const fields = receiptFields(receipt);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(receiptScope(epoch, receipt.rank));
  const content = Buffer.concat([cipher.update(JSON.stringify(fields), "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), content]).toString("base64url");
}

export function openDeletionReceipt(key: Buffer, epoch: string, rank: number, envelope: string): DeletionReceipt {
  if (typeof envelope !== "string" || envelope.length > 65536 || !/^[A-Za-z0-9_-]+$/.test(envelope)) throw new Error("Invalid deletion envelope");
  const encoded = Buffer.from(envelope, "base64url");
  if (encoded.length <= 28 || encoded.toString("base64url") !== envelope) throw new Error("Invalid deletion envelope");
  const decipher = createDecipheriv("aes-256-gcm", key, encoded.subarray(0, 12));
  decipher.setAAD(receiptScope(epoch, rank));
  decipher.setAuthTag(encoded.subarray(12, 28));
  const clear = Buffer.concat([decipher.update(encoded.subarray(28)), decipher.final()]);
  const result = receiptFields(JSON.parse(clear.toString("utf8")));
  if (result.rank !== rank) throw new Error("Invalid deletion receipt rank");
  return result;
}

export async function registerNextDeletion(
  repository: DeletionReceiptRepository, register: DeletionRegister, epoch: string, key: Buffer,
): Promise<string | null> {
  const operation = await repository.claim(epoch);
  if (!operation) return null;
  const envelope = operation.envelope ?? await repository.seal(operation.id, sealDeletionReceipt(key, epoch, operation));
  let receipt: DeletionReceipt;
  try {
    receipt = openDeletionReceipt(key, epoch, operation.rank, envelope);
  } catch {
    throw new DeletionReceiptConflict("Stored deletion receipt cannot be authenticated");
  }
  if (JSON.stringify(receipt) !== JSON.stringify(receiptFields(operation))) throw new DeletionReceiptConflict("Deletion receipt mismatch");
  // A lost write acknowledgement is retried using the stored bytes. Only
  // an exact strong read authorizes finalizing the operation.
  await register.add(epoch, operation.rank, envelope);
  const stored = await register.read(epoch, operation.rank);
  if (stored === null) throw new Error("Deletion receipt unverified");
  if (stored !== envelope) throw new DeletionReceiptConflict("Deletion receipt unverified: external record differs");
  if (!await repository.finish(epoch, operation.id, deletionDigest(envelope))) throw new Error("Deletion finalization unavailable");
  return operation.id;
}

type DeletionEvidenceDomain = "cut" | "release" | "ordinary-cleanup";

export function signDeletionEvidence(privateKey: string, domain: DeletionEvidenceDomain, payload: unknown): string {
  const key = createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== "ed25519") throw new Error("Invalid recovery signing key");
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${encoded}.${sign(null, Buffer.from(`heritage:${domain}:v1:${encoded}`), key).toString("base64url")}`;
}

export function readDeletionEvidence(publicKey: string, domain: DeletionEvidenceDomain, token: string): unknown {
  if (token.length > 8192) throw new Error("Invalid recovery evidence");
  const match = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(token);
  const key = createPublicKey(publicKey);
  const signature = Buffer.from(match?.[2] ?? "", "base64url");
  if (!match || key.asymmetricKeyType !== "ed25519" || signature.toString("base64url") !== match[2]
      || !verify(null, Buffer.from(`heritage:${domain}:v1:${match[1]}`), key, signature)) {
    throw new Error("Unverified recovery evidence");
  }
  return JSON.parse(Buffer.from(match[1], "base64url").toString("utf8"));
}

export async function verifyDeletionRestore(
  register: DeletionRegister, key: Buffer, publicKey: string, signedCut: string | undefined, incident: string,
): Promise<{ cut: DeletionCut; receipts: Array<DeletionReceipt & { envelope: string }> }> {
  if (!signedCut || !deletionUuid(incident)) throw new Error("Independent deletion cut unavailable");
  const cut = readDeletionEvidence(publicKey, "cut", signedCut) as (DeletionCut & { incident: string }) | null;
  if (!cut || cut.incident !== incident || !deletionUuid(cut.epoch) || !Number.isSafeInteger(cut.rank)
    || cut.rank < 0 || cut.rank === Number.MAX_SAFE_INTEGER || typeof cut.digest !== "string"
    || !sha256.test(cut.digest)) throw new Error("Invalid independent deletion cut");
  let previousDigest = emptyDeletionDigest;
  const receipts: Array<DeletionReceipt & { envelope: string }> = [];
  const operations = new Set<string>();
  const memorials = new Set<string>();
  for (let rank = 1; rank <= cut.rank; rank++) {
    const envelope = await register.read(cut.epoch, rank);
    if (envelope === null) throw new Error("Missing deletion receipt");
    const receipt = openDeletionReceipt(key, cut.epoch, rank, envelope);
    if (receipt.previousDigest !== previousDigest || operations.has(receipt.id)
      || memorials.has(receipt.memorialId)) throw new Error("Broken deletion chain");
    operations.add(receipt.id);
    memorials.add(receipt.memorialId);
    previousDigest = deletionDigest(envelope);
    receipts.push({ ...receipt, envelope });
  }
  if (previousDigest !== cut.digest || await register.read(cut.epoch, cut.rank + 1) !== null) {
    throw new Error("Deletion register differs from independent cut");
  }
  return { cut: { epoch: cut.epoch, rank: cut.rank, digest: cut.digest }, receipts };
}
