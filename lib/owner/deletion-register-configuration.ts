import { createHash } from "node:crypto";

// Chef 15 — the qualified digest binds the register identity (store, region,
// site, epoch, receipt key) and the access mode, never a credential. Netlify
// issues the runtime Blobs credential per invocation, so there is nothing to
// renew and a credential change never requires a new qualification.
// The label and arity differ from the retired token-bound format, so the two
// digests cannot collide.
export const deletionRegisterIdentity = "heritage-deletion-register-v1:netlify-runtime";

export function deletionRegisterConfiguration(env: Readonly<Record<string, string | undefined>> = process.env) {
  const { HERITAGE_DELETION_REGISTER_EPOCH: epoch, HERITAGE_DELETION_RECEIPT_KEY: key,
    HERITAGE_DELETION_BLOBS_SITE: site } = env;
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  if (!epoch || !uuid.test(epoch) || !key || !/^[0-9a-f]{64}$/.test(key) || !site || !uuid.test(site)) return null;
  const digest = createHash("sha256")
    .update(JSON.stringify([deletionRegisterIdentity, "eu-central-1", epoch, site, key]))
    .digest("hex");
  return { epoch, site, digest, key: Buffer.from(key, "hex") };
}
