import { createHash } from "node:crypto";
import { deletionUuid, readDeletionEvidence } from "../owner/deletion-ledger.ts";

function hash(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function cleanupScopeSha256(admission) {
  if (!deletionUuid(admission.id) || !["storage-remove", "mux-cancel-upload", "mux-delete-asset"].includes(admission.operation) ||
      !Array.isArray(admission.resources) || !admission.resources.length ||
      admission.resources.some((item) => typeof item !== "string" || !item)) throw new Error("Unverified cleanup scope");
  return hash(JSON.stringify([admission.operation, admission.resources]));
}

export function ordinaryCleanupProof(target, admission, evidence) {
  const scopeSha256 = cleanupScopeSha256(admission);
  const record = JSON.parse(evidence.toString("utf8"));
  if (!record || record.execution !== admission.id || record.target !== target || record.scopeSha256 !== scopeSha256 ||
      (record.result !== "terminal" && record.result !== "refused") || record.executionQuiesced !== true ||
      typeof record.providerEvidence !== "string" || !record.providerEvidence.trim()) {
    throw new Error("Missing verified provider evidence for the cleanup admission");
  }
  return { target, execution: admission.id, scopeSha256, result: record.result, evidenceSha256: hash(evidence) };
}

export function verifyOrdinaryCleanupProof(publicKey, token, target, admission, evidence) {
  const expected = ordinaryCleanupProof(target, admission, evidence);
  const signed = readDeletionEvidence(publicKey, "ordinary-cleanup", token);
  if (!signed || signed.target !== expected.target || signed.execution !== expected.execution ||
      signed.scopeSha256 !== expected.scopeSha256 || signed.result !== expected.result ||
      signed.evidenceSha256 !== expected.evidenceSha256) throw new Error("Cleanup proof does not match the admission");
  return expected;
}
