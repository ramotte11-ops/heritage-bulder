import { redirect } from "next/navigation";
import { AccountWorkshop } from "@/components/owner/AccountWorkshop";
import { getAuthenticatedUser } from "@/lib/supabase/session";

/**
 * UX-F (F09) — « Créer un nouvel hommage », from the family space.
 *
 * The same Builder as `/creer`, on the local drafts of the signed-in account
 * and no other. The account comes from the server session (this route is
 * already covered by the proxy, like all of `/owner`); nothing is written
 * here: the tribute is created by the durable save, as before.
 */
export default async function SpaceCreationPage() {
  const user = await getAuthenticatedUser();
  if (user === null) redirect("/login?next=/owner/creer");
  return <AccountWorkshop key={user.id} account={user.id} />;
}
