import type { SupabaseClient } from "@supabase/supabase-js";
import { MEDIA_READ_URL_TTL_SECONDS } from "@/config/media";
import { isMissingPremiumColumn } from "@/lib/adapters/supabase/premium-schema";

type MediaTermClient = Pick<SupabaseClient, "rpc" | "from">;

/** Server-side recheck. Null means visible without a premium term. */
export async function readPublicMediaTerm(
  client: MediaTermClient,
  slug: string,
): Promise<number | null | undefined> {
  const { data, error } = await client.rpc("read_public_media_term_v1", { p_slug: slug });
  if (error?.code === "PGRST202" && error.message.includes("public.read_public_media_term_v1")) {
    // The function can be missing from the cache on a migrated database.
    // Only a database-level missing column permits the legacy path.
    const probe = await client.from("memorials").select("complete_until").eq("slug", slug).limit(1);
    if (!isMissingPremiumColumn(probe.error, "complete_until")) return undefined;
    const legacy = await client.rpc("read_public_memorial_v1", { p_slug: slug }).select("memorial_id");
    return !legacy.error && Array.isArray(legacy.data) && legacy.data.length === 1 ? null : undefined;
  }
  if (error || !Array.isArray(data) || data.length !== 1) return undefined;
  const until: unknown = data[0]?.complete_until;
  if (until === null) return null;
  const deadline = typeof until === "string" ? Date.parse(until) : NaN;
  return Number.isFinite(deadline) ? deadline : undefined;
}

export async function signPublicStorageRead(input: {
  client: MediaTermClient;
  slug: string;
  sign: (ttl?: number) => Promise<string | null>;
  now?: () => number;
}): Promise<string | null> {
  const deadline = await readPublicMediaTerm(input.client, input.slug);
  if (deadline === undefined) return null;
  if (deadline === null) {
    const url = await input.sign();
    return url !== null && await readPublicMediaTerm(input.client, input.slug) === null ? url : null;
  }

  const now = input.now ?? Date.now;
  const ttl = Math.min(MEDIA_READ_URL_TTL_SECONDS, Math.floor((deadline - now()) / 1000));
  if (ttl <= 0) return null;

  const url = await input.sign(ttl);
  if (url === null) return null;
  if (await readPublicMediaTerm(input.client, input.slug) !== deadline) return null;
  // Storage computes a relative TTL on its own clock. Only return its URL if
  // the token it issued actually expires within the contract.
  try {
    const token = new URL(url).searchParams.get("token")?.split(".");
    if (token?.length !== 3) return null;
    const { exp } = JSON.parse(Buffer.from(token[1], "base64url").toString("utf8"));
    return Number.isSafeInteger(exp) && exp <= Math.floor(deadline / 1000) && exp * 1000 > now() ? url : null;
  } catch {
    return null;
  }
}
