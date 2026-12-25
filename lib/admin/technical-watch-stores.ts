import { getStore } from "@netlify/blobs";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DeletionRegisterAccess } from "@/lib/owner/netlify-deletion-register";
import { parseWatchState, type WatchState } from "./technical-watch";

/**
 * SERVER ONLY. Mission 12-C.4-B — the watch keeps its state twice, so that
 * the outage of either provider is still remembered, confirmed and announced
 * once. Both writes are conditional: of two simultaneous passes, one stops.
 */
export interface WatchStore {
  name: "blobs" | "database";
  load(): Promise<{ state: WatchState | null; tag?: string }>;
  /** `saved: false`: another pass wrote first. */
  save(state: WatchState, tag?: string): Promise<{ saved: boolean; tag?: string }>;
}

const TIMEOUT_MS = 2_500;
const KEY = "state";

/**
 * The Blobs client waits five seconds before each of its retries, longer than
 * a scheduled function lasts. An outage is reported as a refusal, which it
 * does not retry: the next pass is the retry.
 */
async function fetchOnce(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => null);
  return response && response.status < 500 && response.status !== 429 ? response : new Response(null, { status: 424 });
}

/** Its own store, beside the register's and the journal's, which it never opens. */
export function blobsWatchStore(access: DeletionRegisterAccess | null): WatchStore | null {
  if (access?.mode !== "runtime" || !access.writable) return null;
  const { siteID, token, edgeURL, uncachedEdgeURL } = access;
  const store = getStore({
    name: "heritage-technical-watch-v1", siteID, token, edgeURL, uncachedEdgeURL, region: "eu-central-1", consistency: "strong",
    fetch: fetchOnce,
  });
  return {
    name: "blobs",
    async load() {
      const stored = await store.getWithMetadata(KEY, { type: "json", consistency: "strong" });
      return stored ? { state: parseWatchState(stored.data), tag: stored.etag } : { state: null };
    },
    async save(state, tag) {
      const { modified, etag } = await store.setJSON(KEY, state, tag ? { onlyIfMatch: tag } : { onlyIfNew: true });
      return { saved: modified, tag: etag };
    },
  };
}

export async function readWatchState(client: SupabaseClient): Promise<WatchState | null> {
  const { data, error } = await client.rpc("technical_watch_read_v1").abortSignal(AbortSignal.timeout(TIMEOUT_MS));
  if (error) throw error;
  return data === null ? null : parseWatchState(data);
}

/** Also what the notifications are read from. */
export function databaseWatchStore(client: SupabaseClient): WatchStore {
  return {
    name: "database",
    async load() {
      return { state: await readWatchState(client) };
    },
    async save(state) {
      const { data, error } = await client.rpc("technical_watch_write_v1", { p_state: state }).abortSignal(AbortSignal.timeout(TIMEOUT_MS));
      if (error) throw error;
      return { saved: data === true };
    },
  };
}
