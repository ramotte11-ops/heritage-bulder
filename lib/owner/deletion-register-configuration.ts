import { createHash } from "node:crypto";

export function deletionRegisterConfiguration(env: Readonly<Record<string, string | undefined>> = process.env) {
  const { HERITAGE_DELETION_REGISTER_EPOCH: epoch, HERITAGE_DELETION_RECEIPT_KEY: key,
    HERITAGE_DELETION_BLOBS_SITE: site, HERITAGE_DELETION_BLOBS_TOKEN: token } = env;
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  if (!epoch || !uuid.test(epoch) || !key || !/^[0-9a-f]{64}$/.test(key)
    || !site || !uuid.test(site) || !token || !/^\S+$/.test(token)) return null;
  const digest = createHash("sha256")
    .update(JSON.stringify(["heritage-deletion-register-v1", "eu-central-1", epoch, site, key, token]))
    .digest("hex");
  return { epoch, digest, key: Buffer.from(key, "hex") };
}
