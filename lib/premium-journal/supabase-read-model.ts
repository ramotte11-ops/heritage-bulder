// S2 — Lectures seules de la base pour l'export initial et le balayage
// (SERVEUR SEULEMENT, client service_role injecté). Aucune écriture : un
// seul `select` par appel, filtré et paginé par identifiant croissant.
import type { SupabaseClient } from "@supabase/supabase-js";
import { canonicalTimestamp, isJournalUuid, type PremiumTerm } from "./premium-journal";
import type { KeyEntitlementRow, MemorialRow, PremiumReadModel } from "./journal-export";

type Row = Record<string, unknown>;

function termOf(row: Row): PremiumTerm | null {
  if (row.complete_started_at == null) return null;
  return { firstPublishedAt: canonicalTimestamp(row.first_published_at), completeStartedAt: canonicalTimestamp(row.complete_started_at),
    completeUntil: canonicalTimestamp(row.complete_until) };
}

async function rows(query: PromiseLike<{ data: unknown; error: unknown }>): Promise<Row[]> {
  const { data, error } = await query;
  if (error) throw new Error("premium read model: query failed");
  if (!Array.isArray(data)) throw new Error("premium read model: unexpected shape");
  return data as Row[];
}

export function supabasePremiumReadModel(client: Pick<SupabaseClient, "from">): PremiumReadModel {
  return {
    async redeemedKeyEntitlements(after, limit): Promise<KeyEntitlementRow[]> {
      let q = client.from("entitlements").select("id, owner_id, activation_key_hash")
        .eq("status", "redeemed").not("activation_key_hash", "is", null).is("consumption_operation_id", null);
      if (after) q = q.gt("id", after);
      return (await rows(q.order("id").limit(limit))).map((r) => ({ id: String(r.id), ownerId: String(r.owner_id),
        keyHash: String(r.activation_key_hash) }));
    },

    // Pas d'`accessEvents` : `memorial_access_events` et les tables commerce
    // sont fermées à `service_role` (révocation de la fondation, volontaire) et
    // le contrat S2-A n'offre que des lectures par référence. L'énumération
    // des attributions attend une RPC de lecture (anomalie S2-R1, Chef 10).

    async completeMemorials(since, after, limit) {
      let q = client.from("memorials").select("id, first_published_at, complete_started_at, complete_until")
        // Registre des suppressions : l'échéance d'un hommage supprimé définitivement n'est jamais journalisée.
        .not("complete_started_at", "is", null).is("permanently_deleted_at", null);
      if (since) q = q.gte("complete_started_at", since);
      if (after) q = q.gt("id", after);
      return (await rows(q.order("id").limit(limit))).map((r) => ({ id: String(r.id), term: termOf(r)! }));
    },

    async memorials(ids) {
      const unique = [...new Set(ids)].filter(isJournalUuid);
      const result = new Map<string, MemorialRow>();
      if (unique.length === 0) return result;
      const found = await rows(client.from("memorials")
        .select("id, entitlement_id, memorial_type, skin_id, skin_variant, first_published_at, complete_started_at, complete_until")
        .in("id", unique));
      for (const r of found) {
        result.set(String(r.id), { id: String(r.id), entitlementId: (r.entitlement_id as string | null) ?? null,
          memorialType: String(r.memorial_type), skinId: String(r.skin_id), skinVariant: String(r.skin_variant), term: termOf(r) });
      }
      return result;
    },
  };
}
