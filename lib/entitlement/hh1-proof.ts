import { createCipheriv, createDecipheriv, createHash, randomBytes, verify, type KeyObject } from "node:crypto";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export function canonical(value: Json): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new Error("Invalid HH1 integer");
    return String(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const keys = Object.keys(value).sort();
  if (keys.some((key) => !/^[A-Za-z][A-Za-z0-9]*$/.test(key))) throw new Error("Invalid HH1 field");
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
}

export function digest(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export const opaqueId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hexDigest = /^[a-f0-9]{64}$/;

export function dateMillis(value: string): number {
  const instant = Date.parse(value);
  if (!Number.isFinite(instant) || new Date(instant).toISOString() !== value || !/^\d{4}-/.test(value)) {
    throw new Error("Invalid HH1 UTC instant");
  }
  return instant;
}

export function calendarExpiry(issuedAt: string, months: number): string {
  if (!Number.isSafeInteger(months) || months <= 0) throw new Error("Invalid HH1 duration");
  const date = new Date(dateMillis(issuedAt));
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months + 1);
  date.setUTCDate(0);
  date.setUTCDate(Math.min(day, date.getUTCDate()));
  return date.toISOString();
}

export type Kind = "issue" | "replace" | "invalidate" | "revoke" | "extend" | "redeem";
export type Origin = "stripe_direct" | "paid_gift" | "heritage_gift" | "professional" | "administrative";

export type Request = {
  operationId: string;
  rightId: string;
  authorizationId: string;
  actorId: string;
  kind: Kind;
  origin: Origin | null;
  provenanceRef: string | null;
  offerId: "intemporel" | "musulman" | "juif" | "hindou" | null;
  policyVersion: number | null;
  extendUntil: string | null;
  /**
   * 14-T2 — only a consumption (`redeem`) names the tribute it converts;
   * `actorId` is then the owner and `authorizationId` the family's attempt.
   * Absent from every other kind, so their canonical form is unchanged.
   */
  memorialId?: string;
};

export type Candidate = {
  request: Request;
  priorHash: string | null;
  priorExpiry: string | null;
  priorRevision: number;
  priorOrigin: Origin | "historical_etsy" | "historical_unknown" | null;
  nextHash: string | null;
  months: number | null;
};

export type Header = {
  version: 1;
  environment: string;
  epoch: string;
  operationId: string;
  generation: number;
  keyId: string;
  parametersDigest: string;
};

export type Decision = {
  version: 1;
  environment: string;
  epoch: string;
  rank: number;
  previous: string | null;
  operationId: string;
  generation: number;
  candidateDigest: string;
  accepted: boolean;
  decidedAt: string;
  expiresAt: string | null;
};

export type Head = {
  version: 1;
  environment: string;
  epoch: string;
  challenge: string;
  frozen: boolean;
  rank: number;
  digest: string | null;
};

export type Signed<T> = { value: T; signature: string };

export function assertRequest(request: Request): void {
  const { operationId, rightId, authorizationId, actorId, kind, origin, provenanceRef, offerId, policyVersion, extendUntil, memorialId } = request;
  const redeem = kind === "redeem";
  if (redeem !== (typeof memorialId === "string") || (memorialId !== undefined && typeof memorialId !== "string")) {
    throw new Error("Invalid HH1 request");
  }
  const base = { operationId, rightId, authorizationId, actorId, kind, origin, provenanceRef, offerId, policyVersion, extendUntil };
  const definedKeys = canonical(redeem ? { ...base, memorialId: memorialId as string } : base);
  if (canonical(request) !== definedKeys ||
      [operationId, rightId, authorizationId, actorId, ...(provenanceRef ? [provenanceRef] : []), ...(redeem ? [memorialId as string] : [])]
        .some((id) => !opaqueId.test(id)) ||
      (provenanceRef !== null && !opaqueId.test(provenanceRef)) ||
      !["issue", "replace", "invalidate", "revoke", "extend", "redeem"].includes(kind)) {
    throw new Error("Invalid HH1 request");
  }
  if (kind === "issue") {
    const timed = origin === "heritage_gift" || origin === "paid_gift" || origin === "professional";
    if (origin === null || !["stripe_direct", "paid_gift", "heritage_gift", "professional", "administrative"].includes(origin) ||
        offerId === null || !["intemporel", "musulman", "juif", "hindou"].includes(offerId) ||
        (timed ? policyVersion === null || !Number.isSafeInteger(policyVersion) || policyVersion < 1 : policyVersion !== null) ||
        (["stripe_direct", "paid_gift", "professional"].includes(origin) && provenanceRef === null)) {
      throw new Error("Invalid HH1 issuance");
    }
  } else if (origin !== null || provenanceRef !== null || offerId !== null || policyVersion !== null) {
    throw new Error("HH1 mutation cannot reclassify provenance");
  }
  if ((kind === "extend") !== (extendUntil !== null)) throw new Error("Invalid HH1 extension");
  if (extendUntil !== null) dateMillis(extendUntil);
}

function assertCandidate(candidate: Candidate): void {
  const { request, priorHash, priorExpiry, priorRevision, priorOrigin, nextHash, months } = candidate;
  assertRequest(request);
  if (canonical(candidate) !== canonical({ request, priorHash, priorExpiry, priorRevision, priorOrigin, nextHash, months }) ||
      [priorHash, nextHash].some((hash) => hash !== null && !hexDigest.test(hash)) ||
      !Number.isSafeInteger(priorRevision) || priorRevision < 0 ||
      (["issue", "replace"].includes(request.kind) !== (nextHash !== null)) ||
      (request.kind === "issue" && (priorRevision !== 0 || priorHash !== null || priorExpiry !== null || priorOrigin !== null)) ||
      (request.kind !== "issue" && (priorOrigin === null ||
        !["stripe_direct", "paid_gift", "heritage_gift", "professional", "administrative", "historical_etsy", "historical_unknown"].includes(priorOrigin))) ||
      (request.policyVersion !== null ? months === null || !Number.isSafeInteger(months) || months < 1 : months !== null)) {
    throw new Error("Invalid HH1 candidate");
  }
  if (priorExpiry !== null) dateMillis(priorExpiry);
}

export function decisionExpiry(candidate: Candidate, instant: string): string | null {
  dateMillis(instant);
  if (candidate.request.kind === "issue") return candidate.months === null ? null : calendarExpiry(instant, candidate.months);
  if (candidate.request.kind === "extend") {
    const extension = candidate.request.extendUntil;
    if (extension === null || candidate.priorExpiry === null || extension <= instant || extension <= candidate.priorExpiry) {
      throw new Error("Invalid HH1 extension decision");
    }
    return extension;
  }
  if (candidate.request.kind === "replace" && candidate.priorExpiry !== null && instant >= candidate.priorExpiry) {
    throw new Error("HH1 replacement expired");
  }
  if (candidate.request.kind === "redeem" && candidate.priorExpiry !== null && instant >= candidate.priorExpiry) {
    throw new Error("HH1 redemption expired");
  }
  return candidate.priorExpiry;
}

export function sealCandidate(header: Header, candidate: Candidate, key: Buffer): string {
  assertCandidate(candidate);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(canonical(header)));
  const ciphertext = Buffer.concat([cipher.update(canonical(candidate), "utf8"), cipher.final()]);
  return canonical({ header, nonce: nonce.toString("hex"), ciphertext: ciphertext.toString("hex"), tag: cipher.getAuthTag().toString("hex") });
}

export function openCandidate(text: string, expected: Header, key: Buffer): Candidate {
  const { header, nonce, ciphertext, tag } = JSON.parse(text);
  if (canonical({ header, nonce, ciphertext, tag }) !== text || canonical(header) !== canonical(expected) ||
      !/^[0-9a-f]{24}$/.test(nonce) || !/^(?:[0-9a-f]{2})+$/.test(ciphertext) || !/^[0-9a-f]{32}$/.test(tag)) {
    throw new Error("Invalid HH1 envelope");
  }
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(nonce, "hex"));
  decipher.setAAD(Buffer.from(canonical(expected)));
  decipher.setAuthTag(Buffer.from(tag, "hex"));
  const payload = Buffer.concat([decipher.update(Buffer.from(ciphertext, "hex")), decipher.final()]).toString("utf8");
  const candidate: Candidate = JSON.parse(payload);
  assertCandidate(candidate);
  if (payload !== canonical(candidate) || candidate.request.operationId !== expected.operationId ||
      digest(canonical(candidate.request)) !== expected.parametersDigest) throw new Error("Invalid HH1 payload");
  return candidate;
}

export function verifySigned<T extends Decision | Head>(domain: "decision" | "head", proof: Signed<T>, key: KeyObject): T {
  if (!/^[0-9a-f]{128}$/.test(proof.signature) || !verify(
    null, Buffer.from(`heritage-hh1-v1:${domain}:\n${canonical(proof.value)}`), key, Buffer.from(proof.signature, "hex"),
  )) throw new Error("Invalid HH1 attestation");
  return proof.value;
}
