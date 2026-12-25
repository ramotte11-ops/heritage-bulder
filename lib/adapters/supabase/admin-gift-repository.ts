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

  async issue(gift: { adminAuthUserId: string; operationId: string; offerId: string; keyHash: string }): Promise<
    { outcome: "created"; expiresAt: string } | { outcome: "already_created" | "closed" | "conflict" }
  > {
    const { data, error } = await this.client.rpc("admin_gift_issue_v1", {
      p_admin_auth_user_id: gift.adminAuthUserId, p_operation_id: gift.operationId, p_offer_id: gift.offerId, p_key_hash: gift.keyHash,
    });
    if (error) throw error;
    const { outcome, expiresAt } = (data ?? {}) as { outcome?: unknown; expiresAt?: unknown };
    if (outcome === "created" && typeof expiresAt === "string") return { outcome, expiresAt };
    if (outcome === "already_created" || outcome === "closed" || outcome === "conflict") return { outcome };
    throw new Error("unexpected premium gift answer");
  }

  /** `false` on a database without this function: it cannot have issued any gift. */
  async isManagedRight(entitlementId: string): Promise<boolean> {
    const { data, error } = await this.client.rpc("admin_right_is_managed_v1", { p_entitlement_id: entitlementId });
    if (error?.code === "PGRST202") return false;
    if (error) throw error;
    return data === true;
  }
}
