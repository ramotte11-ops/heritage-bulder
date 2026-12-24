import { notFound, redirect } from "next/navigation";
import { requireAdminForRequest } from "@/lib/admin/admin-session";

/**
 * Refus d'une page commerciale. L'équipe HERITAGE est conduite à la page
 * Sécurité, qui dit ce qu'il manque (code, application, droits) ; toute autre
 * personne reçoit la même page introuvable qu'avant.
 */
export async function denySales(): Promise<never> {
  if ((await requireAdminForRequest()).status === "granted") redirect("/admin/securite");
  notFound();
}
