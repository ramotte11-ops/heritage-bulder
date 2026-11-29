import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * 05-R2-B — is the complete offer's term (06-F : ten years of public
 * visibility, three months of private recovery, twelve months of technical
 * archive) actually in service in THIS database?
 *
 * The term exists only where the 06-F migration is applied: it adds
 * `memorials.complete_until` and the triggers that set it at the first
 * complete publication. Read-only probe of that column on the memorial the
 * caller is already authorized for. Fail closed: only a successful read is
 * `"active"`. A missing column (42703, see premium-schema.ts) and any other
 * failure are `"inactive"`, so the confirmation never presents the ten years
 * as a guarantee the database does not enforce.
 *
 * Display only. Nothing here decides publication, visibility or access.
 */
export type PremiumTermActivation = "active" | "inactive";

export async function readPremiumTermActivation(
  client: SupabaseClient,
  memorialId: string,
): Promise<PremiumTermActivation> {
  try {
    const { error } = await client.from("memorials").select("complete_until").eq("id", memorialId).limit(1);
    return error === null ? "active" : "inactive";
  } catch {
    return "inactive";
  }
}
