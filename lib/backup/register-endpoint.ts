// COR-03 — Point de lecture des registres pour la machine de sauvegarde.
// ÉTEINT par défaut (404). Il évite de confier à cette machine un jeton
// Netlify, qui agirait sur tout le compte : elle ne reçoit qu'un droit de
// lecture, et seulement des pages déjà chiffrées pour les clés hors ligne.
// Un jeton de lecture volé ne révèle donc aucun contenu.
import { createHash, timingSafeEqual } from "node:crypto";
import type { DeletionRegisterAccess } from "@/lib/owner/netlify-deletion-register";
import { parseRecipient } from "./age";
import { blobsRegister, REGISTER_STORES, registerPage, type RegisterName, type RegisterStore } from "./registers";

type Env = Readonly<Record<string, string | undefined>>;
const absent = () => new Response(null, { status: 404, headers: { "cache-control": "no-store" } });

function authorized(request: Request, expected: string | undefined): boolean {
  const token = /^Bearer ([\x21-\x7e]{32,200})$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token || !/^[0-9a-f]{64}$/.test(expected ?? "")) return false;
  return timingSafeEqual(createHash("sha256").update(token).digest(), Buffer.from(expected as string, "hex"));
}

export async function serveRegisterPage(request: Request, env: Env, access: DeletionRegisterAccess | null,
  storeOf: (name: RegisterName) => Pick<RegisterStore, "list" | "get"> = (name) => blobsRegister({ ...(access as DeletionRegisterAccess), region: "eu-central-1" }, name)): Promise<Response> {
  if (env.HERITAGE_BACKUP_REGISTERS !== "enabled" || !access || request.method !== "GET" || !authorized(request, env.HERITAGE_BACKUP_REGISTERS_TOKEN_SHA256)) return absent();
  const query = new URL(request.url).searchParams;
  const store = REGISTER_STORES.find((name) => name === query.get("store"));
  if (!store) return absent();
  try {
    const recipients = (env.HERITAGE_BACKUP_RECIPIENTS ?? "").split(",").filter(Boolean).map(parseRecipient);
    const page = await registerPage(storeOf(store), query.get("after") ?? "", recipients);
    return new Response(page.sealed as BodyInit, { headers: { "content-type": "application/octet-stream", "cache-control": "no-store", "x-heritage-entries": String(page.entries),
      "x-heritage-size": String(page.size), "x-heritage-sha256": page.sha256, ...(page.next ? { "x-heritage-next": Buffer.from(page.next).toString("base64url") } : {}) } });
  } catch {
    console.error("backup_registers_unavailable");
    return new Response(null, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
