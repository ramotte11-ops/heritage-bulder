import { SupabaseAdminDashboardRepository } from "@/lib/adapters/supabase/admin-dashboard-repository";
import { SupabaseAdminMemorialListRepository } from "@/lib/adapters/supabase/admin-memorial-list-repository";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { requireAdminForRequest } from "./admin-session";
import type { DashboardMemorial } from "./dashboard";
import { reading, type Reading } from "./dashboard-session";
import {
  pageOfMemorials,
  type MemorialListCriteria,
  type MemorialListItem,
  type MemorialPage,
  type MemorialSearch,
} from "./memorial-list";

/**
 * SERVER ONLY. Mission 12-C.2 — the only way into the memorial list. The
 * gate is inside, as for every entry point of ./admin-session.ts.
 *
 * The status of a memorial is a rule over several dates and the current
 * time, held in TypeScript. Rather than a second version of it written as
 * database filters, the list filters and pages here, on the server, over
 * the rows the dashboard counts. Only the requested page leaves it, and
 * only that page's owners are read.
 */
export interface OwnedMemorialPage extends Omit<MemorialPage, "items"> {
  items: (MemorialListItem & { ownerEmail: string | null })[];
}

export type MemorialListOutcome = { status: "denied" } | Reading<OwnedMemorialPage>;

async function matcher(
  repository: SupabaseAdminMemorialListRepository,
  search: MemorialSearch | null,
): Promise<(memorial: DashboardMemorial) => boolean> {
  if (!search) return () => true;
  if (search.by === "id") {
    return (memorial) => memorial.id === search.id || memorial.entitlementId === search.id;
  }
  const ids = new Set(await repository.findMemorialIdsByOwnerEmail(search.email));
  return (memorial) => ids.has(memorial.id);
}

export async function loadMemorialList(
  criteria: MemorialListCriteria,
  search: MemorialSearch | null,
  now: Date = new Date(),
): Promise<MemorialListOutcome> {
  const gate = await requireAdminForRequest();
  if (gate.status !== "granted") return { status: "denied" };

  return reading("memorial list", async () => {
    const client = createServiceRoleSupabaseClient();
    const repository = new SupabaseAdminMemorialListRepository(client);
    const [memorials, matches] = await Promise.all([
      new SupabaseAdminDashboardRepository(client).findMemorials(now),
      matcher(repository, search),
    ]);
    const page = pageOfMemorials(memorials, criteria, matches, now);
    const emails = await repository.findOwnerEmails(page.items.map((item) => item.memorial.id));
    return {
      ...page,
      items: page.items.map((item) => ({ ...item, ownerEmail: emails.get(item.memorial.id) ?? null })),
    };
  });
}
