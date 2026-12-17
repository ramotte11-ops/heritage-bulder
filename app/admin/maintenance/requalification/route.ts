import { readAdminRegisterRequalification } from "@/lib/admin/register-requalification";

export const dynamic = "force-dynamic";

/**
 * Chef 15, B3 — administrateurs uniquement, lecture seule, sans effet de bord.
 * Renvoie le script SQL Editor de requalification native du registre, établi
 * par le déploiement lui-même : la clé des reçus ne quitte jamais le runtime.
 * Un visiteur non administrateur reçoit un 404, comme les pages /admin.
 */
export async function GET(): Promise<Response> {
  const body = await readAdminRegisterRequalification();
  if (body === null) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
