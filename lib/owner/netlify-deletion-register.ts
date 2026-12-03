import { getStore } from "@netlify/blobs";
import type { DeletionRegister } from "./deletion-ledger";

export function netlifyDeletionRegister(
  env: Readonly<Record<string, string | undefined>> = process.env, deadline?: AbortSignal,
): DeletionRegister {
  const { HERITAGE_DELETION_BLOBS_SITE: siteID, HERITAGE_DELETION_BLOBS_TOKEN: token } = env;
  if (!siteID || !token) throw new Error("Deletion register unavailable");
  const store = getStore({ name: "heritage-deletion-register-v1", siteID, token, region: "eu-central-1",
    consistency: "strong", fetch: (input, init) => {
      const signals = [AbortSignal.timeout(3000)];
      if (init?.signal) signals.push(init.signal);
      if (deadline) signals.push(deadline);
      return fetch(input, { ...init, signal: AbortSignal.any(signals) });
    } });
  return {
    async add(epoch, rank, envelope) {
      await store.set(`${epoch}/${rank}`, envelope, { onlyIfNew: true });
    },
    read(epoch, rank) {
      return store.get(`${epoch}/${rank}`, { type: "text", consistency: "strong" });
    },
  };
}
