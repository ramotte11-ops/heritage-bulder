import { getAuthenticatedUser } from "@/lib/supabase/session";

/**
 * UX-F (F09) — the account signed in right now, for a page this browser
 * rendered earlier. Read-only: the caller's own id, or `null`.
 */
export async function GET() {
  const user = await getAuthenticatedUser();
  return Response.json({ account: user?.id ?? null }, { headers: { "Cache-Control": "no-store" } });
}
