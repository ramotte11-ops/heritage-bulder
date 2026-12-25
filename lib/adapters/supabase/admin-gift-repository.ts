import type { SupabaseClient } from "@supabase/supabase-js";
import { PAGE_SIZE, parseGiftPage, type PremiumGiftPage } from "@/lib/admin/premium-gifts";

/** SERVER ONLY. Mission 12-C.5 — one RPC per method: the HH1 tables stay closed to `service_role`. */
export class SupabaseAdminGiftRepository {
  constructor(private readonly client: SupabaseClient) {}

  async findPage(page: number): Promise<PremiumGiftPage> {
    const { data, error } = await this.client.rpc("admin_gifts_read_v1", { p_limit: PAGE_SIZE, p_offset: (page - 1) * PAGE_SIZE });
    if (error) throw error;
    return parseGiftPage(data, page);
  }

  /** `false` on a database without this function: it cannot have issued any gift. */
  async isManagedRight(entitlementId: string): Promise<boolean> {
    const { data, error } = await this.client.rpc("admin_right_is_managed_v1", { p_entitlement_id: entitlementId });
    if (error?.code === "PGRST202") return false;
    if (error) throw error;
    return data === true;
  }
}
