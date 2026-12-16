import type { SupabaseClient } from "@supabase/supabase-js";
import type { PremiumKeyConversionPort } from "@/lib/entitlement/premium-key-conversion";

/**
 * SERVER ONLY. Chef 14, 14-T2 — les deux RPC SQL de la conversion par clé,
 * appelées avec le client service_role. Aucune logique ici : la base décide,
 * `premium-key-conversion.ts` traduit. Une erreur réseau ou SQL remonte et
 * devient « indisponible » ; jamais un succès supposé.
 */
export class SupabasePremiumKeyConversionRepository implements PremiumKeyConversionPort {
  constructor(private readonly client: SupabaseClient) {}

  async preview(input: { ownerId: string; authUserId: string; memorialId: string; keyHash: string }): Promise<unknown> {
    const { data, error } = await this.client.rpc("preview_memorial_key_conversion_v1", {
      p_owner_id: input.ownerId,
      p_auth_user_id: input.authUserId,
      p_memorial_id: input.memorialId,
      p_key_hash: input.keyHash,
    });
    if (error) throw error;
    return data;
  }

  async convert(input: { ownerId: string; authUserId: string; memorialId: string; keyHash: string; attemptId: string }): Promise<unknown> {
    const { data, error } = await this.client.rpc("convert_memorial_with_activation_key_v1", {
      p_owner_id: input.ownerId,
      p_auth_user_id: input.authUserId,
      p_memorial_id: input.memorialId,
      p_key_hash: input.keyHash,
      p_attempt_id: input.attemptId,
    });
    if (error) throw error;
    return data;
  }
}
