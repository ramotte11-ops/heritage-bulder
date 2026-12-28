import { readAdminMaintenanceStatus } from "@/lib/admin/maintenance-session";

export const dynamic = "force-dynamic";

/**
 * Chef 15 — administrateurs uniquement, lecture seule, sans effet de bord.
 * Expose l'observation déjà calculée par `readAdminMaintenanceStatus` :
 * état du registre des suppressions (lecture forte par l'accès natif du
 * déploiement), file et reprise. Permet de vérifier l'accès réel au registre
 * sur l'adresse permanente d'un déploiement de production avant publication.
 * Un visiteur non administrateur reçoit un 404, comme les pages /admin.
 */
export async function GET(): Promise<Response> {
  const status = await readAdminMaintenanceStatus();
  if (status === null) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return Response.json(status, { headers: { "Cache-Control": "no-store" } });
}
