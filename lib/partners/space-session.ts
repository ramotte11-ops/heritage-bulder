import { createHash } from "node:crypto";
import { unstable_rethrow } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server-client";
import { partnerRepositoryRuntime } from "@/lib/partners/runtime";
import type { PartnerSpace } from "./types";

/**
 * SERVER ONLY. INFLUENCE-01 — l'unique entrée de l'espace partenaire.
 *
 * L'identité vient de la session Supabase existante, relue en ligne à chaque
 * demande. Une session ouverte par MOT DE PASSE ne suffit pas : le projet
 * n'impose pas la confirmation d'adresse à l'inscription, quelqu'un pourrait
 * donc avoir ouvert un compte familial avec l'adresse d'un partenaire. Seule
 * une session ouverte par un code reçu à cette adresse (`amr` signé) donne
 * accès. Aucun identifiant de partenaire n'est jamais reçu du navigateur.
 */
const MAILBOX_METHODS = new Set(["otp", "magiclink"]);

/** Le claim signé atteste-t-il que la session a été ouverte par un code reçu par courriel ? */
export function openedByMailbox(amr: unknown): boolean {
  return Array.isArray(amr) && amr.some((entry: unknown) =>
    entry !== null && typeof entry === "object" && MAILBOX_METHODS.has(String((entry as { method?: unknown }).method)));
}

export type PartnerSpaceOutcome =
  | { status: "visitor" }
  /** Connecté autrement que par un code reçu à cette adresse. */
  | { status: "code_required" }
  /** Aucun partenariat rattaché à ce compte (ou accès retiré) : une seule réponse. */
  | { status: "none" }
  | { status: "unavailable" }
  | { status: "ready"; space: PartnerSpace };

export const SPACE_PAGE_SIZE = 50;

export async function loadPartnerSpace(page: number): Promise<PartnerSpaceOutcome> {
  try {
    const { auth } = await createServerSupabaseClient();
    const session = await auth.getSession();
    const token = session.data.session?.access_token;
    if (session.error || !token) return { status: "visitor" };
    const verified = await auth.getClaims(token);
    // Relecture en ligne : une session révoquée n'est plus honorée.
    const identity = await auth.getUser(token);
    const user = identity.data.user;
    if (verified.error || identity.error || !user || user.is_anonymous || verified.data?.claims.sub !== user.id) return { status: "visitor" };
    if (!openedByMailbox(verified.data.claims.amr)) return { status: "code_required" };
    const repository = partnerRepositoryRuntime();
    if (repository === null) return { status: "unavailable" };
    const read = await repository.space(user.id, (page - 1) * SPACE_PAGE_SIZE, SPACE_PAGE_SIZE);
    if (read.outcome === "none") return { status: "none" };
    return { status: "ready", space: {
      partner: read.partner, terms: read.terms, rules: read.rules, totals: read.totals, sales: read.sales, payouts: read.payouts, settlements: read.settlements,
    } };
  } catch (error) {
    unstable_rethrow(error);
    console.error("Partner space unavailable:", error instanceof Error ? error.name : "unknown");
    return { status: "unavailable" };
  }
}

/** Jeton d'invitation : 32 octets aléatoires en base64url. Seule son empreinte est conservée. */
export const INVITATION_TOKEN = /^[A-Za-z0-9_-]{43}$/;
export const invitationHash = (token: string): string => createHash("sha256").update(token).digest("hex");

/** « ca•••••@exemple.fr » : assez pour reconnaître sa propre adresse. */
export function maskedEmail(email: string): string {
  const at = email.lastIndexOf("@");
  return `${email.slice(0, Math.min(2, Math.max(1, at - 1)))}•••••${email.slice(at)}`;
}
