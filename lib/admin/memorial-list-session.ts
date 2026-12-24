import { SupabaseAdminMemorialListRepository } from "@/lib/adapters/supabase/admin-memorial-list-repository";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { requireAdminForRequest } from "./admin-session";
import { reading, type Reading } from "./dashboard-session";
import {
  bucketsWanted,
  PAGE_SIZE,
  type MemorialListCriteria,
  type MemorialPage,
  type MemorialSearch,
} from "./memorial-list";

/**
 * SERVER ONLY. Mission 12-C.2 — the only way into the memorial list. The
 * gate is inside, as for every entry point of ./admin-session.ts.
 */
export type MemorialListOutcome = { status: "denied" } | Reading<MemorialPage>;

export async function loadMemorialList(
  criteria: MemorialListCriteria,
  search: MemorialSearch | null,
  now: Date = new Date(),
): Promise<MemorialListOutcome> {
  const gate = await requireAdminForRequest();
  if (gate.status !== "granted") return { status: "denied" };

  return reading("memorial list", async () => {
    const repository = new SupabaseAdminMemorialListRepository(createServiceRoleSupabaseClient());
    const ownerId = search?.by === "email" ? await repository.findOwnerId(search.email) : undefined;
    if (ownerId === null) return { items: [], count: 0, page: 1, pageCount: 1 };

    return repository.findPage(
      { ...bucketsWanted(criteria), ownerId, id: search?.by === "id" ? search.id : undefined },
      { page: criteria.page, size: PAGE_SIZE, oldestFirst: criteria.tri === "anciens" },
      now,
    );
  });
}
