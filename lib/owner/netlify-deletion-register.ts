import { getStore } from "@netlify/blobs";
import type { DeletionRegister } from "./deletion-ledger";

type Env = Readonly<Record<string, string | undefined>>;

// Chef 15 — the hosted application can only build runtime access: the Blobs
// credential Netlify injects into each Function invocation (Next.js server
// handler and scheduled functions included). The Functions runtime writes it
// to NETLIFY_BLOBS_CONTEXT and exposes the request context, including
// deploy.context and deploy.published, through the Netlify global. Nothing is
// stored or renewed. Operator access exists only for
// scripts/db/deletion-recovery.mjs, with a credential created for one
// intervention on the operator workstation and revoked afterwards.
export type DeletionRegisterAccess =
  | { mode: "runtime"; siteID: string; token: string; edgeURL: string; uncachedEdgeURL: string; writable: boolean }
  | { mode: "operator"; siteID: string; token: string; writable: true };

export interface NetlifyRuntime {
  env?: { get(key: string): string | undefined };
  context?: { site?: { id?: unknown }; deploy?: { context?: unknown; published?: unknown } } | null;
}

function https(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

export function runtimeDeletionRegisterAccess(
  env: Env = process.env,
  runtime: NetlifyRuntime | undefined = (globalThis as { Netlify?: NetlifyRuntime }).Netlify,
  injected: unknown = (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext,
): DeletionRegisterAccess | null {
  const site = env.HERITAGE_DELETION_BLOBS_SITE;
  const deploy = runtime?.context?.deploy;
  // Same source and precedence as @netlify/blobs reads its injected context.
  const encoded = injected || (runtime?.env ? runtime.env.get("NETLIFY_BLOBS_CONTEXT") : env.NETLIFY_BLOBS_CONTEXT);
  if (!site || typeof encoded !== "string" || runtime?.context?.site?.id !== site
    || deploy?.context !== "production") return null;
  let blobs: Record<string, unknown> | null;
  try {
    blobs = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
  } catch {
    return null;
  }
  const { siteID, token, edgeURL, uncachedEdgeURL } = blobs ?? {};
  if (siteID !== site || typeof token !== "string" || !token || !https(edgeURL) || !https(uncachedEdgeURL)) return null;
  // A locked or older production deploy may read for verification. Only the
  // published production deploy may append a receipt.
  return { mode: "runtime", siteID: site, token, edgeURL, uncachedEdgeURL, writable: deploy.published === true };
}

export function operatorDeletionRegisterAccess(env: Env = process.env): DeletionRegisterAccess {
  const { HERITAGE_DELETION_BLOBS_SITE: siteID, HERITAGE_RECOVERY_BLOBS_TOKEN: token } = env;
  if (!siteID || !token || !/^\S+$/.test(token)) throw new Error("Operator register access unavailable");
  return { mode: "operator", siteID, token, writable: true };
}

export function netlifyDeletionRegister(
  env: Env = process.env, deadline?: AbortSignal,
  access: DeletionRegisterAccess | null = runtimeDeletionRegisterAccess(env),
): DeletionRegister {
  if (!access) throw new Error("Deletion register unavailable");
  // Explicit options keep the verified site and endpoints; nothing falls back
  // to another site's store or to the default us-east-2 region.
  const endpoints = access.mode === "runtime" ? { edgeURL: access.edgeURL, uncachedEdgeURL: access.uncachedEdgeURL } : {};
  const store = getStore({ name: "heritage-deletion-register-v1", siteID: access.siteID, token: access.token,
    ...endpoints, region: "eu-central-1", consistency: "strong", fetch: (input, init) => {
      const signals = [AbortSignal.timeout(3000)];
      if (init?.signal) signals.push(init.signal);
      if (deadline) signals.push(deadline);
      return fetch(input, { ...init, signal: AbortSignal.any(signals) });
    } });
  return {
    async add(epoch, rank, envelope) {
      if (!access.writable) throw new Error("Deletion register is read-only for this deploy");
      await store.set(`${epoch}/${rank}`, envelope, { onlyIfNew: true });
    },
    read(epoch, rank) {
      return store.get(`${epoch}/${rank}`, { type: "text", consistency: "strong" });
    },
  };
}
