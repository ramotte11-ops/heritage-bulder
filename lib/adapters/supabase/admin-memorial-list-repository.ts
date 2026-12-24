import type { SupabaseClient } from "@supabase/supabase-js";
import { SupabaseOwnerRepository } from "./owner-repository";

/**
 * SERVER ONLY. Mission 12-C.2 — what the memorial list adds to the
 * dashboard reads: who owns a memorial. Same `SELECT` already held by
 * `service_role`, named columns, no content, no write method.
 */
export class SupabaseAdminMemorialListRepository {
  constructor(private readonly client: SupabaseClient) {}

  /** The memorials of the owner holding exactly this address. */
  async findMemorialIdsByOwnerEmail(email: string): Promise<string[]> {
    // Delegated, as Support does: the exact-match rule has a single home.
    const owner = await new SupabaseOwnerRepository(this.client).findByEmail(email);
    if (!owner) return [];

    const { data, error } = await this.client
      .from("memorials")
      .select("id")
      .eq("owner_id", owner.id)
      .returns<{ id: string }[]>();
    if (error) throw error;
    return (data ?? []).map((row) => row.id);
  }

  /** Email by memorial id, for the memorials of one page only. */
  async findOwnerEmails(memorialIds: readonly string[]): Promise<Map<string, string>> {
    if (memorialIds.length === 0) return new Map();

    const memorials = await this.client
      .from("memorials")
      .select("id, owner_id")
      .in("id", [...memorialIds])
      .returns<{ id: string; owner_id: string }[]>();
    if (memorials.error) throw memorials.error;

    const rows = memorials.data ?? [];
    const owners = await this.client
      .from("owners")
      .select("id, email")
      .in("id", [...new Set(rows.map((row) => row.owner_id))])
      .returns<{ id: string; email: string }[]>();
    if (owners.error) throw owners.error;

    const emails = new Map((owners.data ?? []).map((owner) => [owner.id, owner.email]));
    return new Map(
      rows.flatMap((row) => {
        const email = emails.get(row.owner_id);
        return email === undefined ? [] : [[row.id, email] as const];
      }),
    );
  }
}
