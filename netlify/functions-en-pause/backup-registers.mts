import { serveRegisterPage } from "../../lib/backup/register-endpoint";
import { runtimeDeletionRegisterAccess } from "../../lib/owner/netlify-deletion-register";

// COR-03 — éteint par défaut (HERITAGE_BACKUP_REGISTERS) : voir lib/backup/register-endpoint.ts.
// Répond aussi quand le site est fermé par un incident : c'est là qu'une copie sert.
export default async function backupRegisters(request: Request): Promise<Response> {
  return serveRegisterPage(request, process.env, runtimeDeletionRegisterAccess());
}
