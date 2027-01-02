import { randomBytes } from "node:crypto";
import { unstable_rethrow } from "next/navigation";
import { PartnerRepositoryError, type PartnerRepository, type PayoutInput, type PayoutResult, type SaleDecision } from "@/lib/partners/partner-repository";
import type { ActivationResult, PartnerManager } from "@/lib/partners/partner-manager";
import { partnerManagerRuntime, partnerRepositoryRuntime, reconcilePartnerSales } from "@/lib/partners/runtime";
import { invitationHash } from "@/lib/partners/space-session";
import type { PartnerExport, PartnerInput, PartnerSettings, PartnerSettingsInput, PartnerSettlementKind, PartnerSheet, PartnersOverview } from "@/lib/partners/types";
import { requireAdminForRequest } from "./admin-session";
import { reading, type Reading } from "./dashboard-session";
import { authorizeSensitiveOperation, type SensitiveRefusal } from "./sensitive-access";

/**
 * SERVER ONLY. INFLUENCE-01 — la seule entrée vers les partenaires pour
 * l'administration. La garde est à l'intérieur de chaque fonction.
 *
 * Lecture : toute personne de l'équipe HERITAGE (garde existante). Écriture :
 * la garde des opérations sensibles existante (double authentification de
 * moins de dix minutes, `commerce.price.manage`), sans nouvelle capacité.
 * Un partenaire n'est jamais administrateur : son compte ne porte aucun rôle.
 */
type Denied = { status: "denied" };
export type PartnerRefusal = SensitiveRefusal | "unavailable" | "invalid";

async function read<T>(name: string, run: (repository: PartnerRepository) => Promise<T>): Promise<Denied | Reading<T>> {
  if ((await requireAdminForRequest()).status !== "granted") return { status: "denied" };
  const repository = partnerRepositoryRuntime();
  return repository === null ? { status: "unavailable" } : reading(name, () => run(repository));
}

export const loadPartners = (): Promise<Denied | Reading<{ overview: PartnersOverview; settings: PartnerSettings }>> =>
  read("partners", async (repository) => {
    const [overview, settings] = await Promise.all([repository.overview(), repository.settings()]);
    return { overview, settings };
  });

export const loadPartnerSettings = (): Promise<Denied | Reading<PartnerSettings>> => read("partner settings", (repository) => repository.settings());

export const SALES_PAGE_SIZE = 50;
export const loadPartnerSheet = (partnerId: string, page: number): Promise<Denied | Reading<PartnerSheet | null>> =>
  read("partner sheet", async (repository) => {
    const sheet = await repository.sheet(partnerId, (page - 1) * SALES_PAGE_SIZE, SALES_PAGE_SIZE);
    return sheet.outcome === "found" ? sheet : null;
  });

export const loadPartnerExport = (from: string, to: string, partnerId: string | null): Promise<Denied | Reading<PartnerExport>> =>
  read("partner export", (repository) => repository.exportAccounting(from, to, partnerId));

async function write<T>(action: string, code: string | null, run: (repository: PartnerRepository, actor: string) => Promise<T>): Promise<T | { status: PartnerRefusal }> {
  try {
    const access = await authorizeSensitiveOperation(code);
    if ("status" in access) return access;
    const repository = partnerRepositoryRuntime();
    return repository === null ? { status: "unavailable" } : await run(repository, access.adminAuthUserId);
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof PartnerRepositoryError && error.code === "invalid") return { status: "invalid" };
    console.error("Admin partner action failed:", action, error instanceof Error ? error.name : "unknown");
    return { status: "failed" };
  }
}

const withManager = <T>(repository: PartnerRepository, run: (manager: PartnerManager) => Promise<T>): Promise<T> | { status: "unavailable" } => {
  const manager = partnerManagerRuntime(repository);
  return manager === null ? { status: "unavailable" } : run(manager);
};

export const savePartner = (code: string | null, partnerId: string | null, partner: PartnerInput) =>
  write("save", code, async (repository, actor) => {
    const result = await repository.save(actor, partnerId, partner);
    return result.outcome === "refused" ? { status: "refused" as const, reason: result.reason } : { status: "saved" as const, partnerId: result.partner_id, verificationLost: result.verification_lost };
  });

/** La fondatrice confirme avoir contrôlé elle-même l'identité professionnelle. Aucun service extérieur n'est appelé. */
export const verifyBusiness = (code: string | null, partnerId: string, evidence: string) =>
  write("verify business", code, async (repository, actor) => {
    const result = await repository.verifyBusiness(actor, partnerId, evidence);
    return result.outcome === "refused" ? { status: "refused" as const, reason: result.reason } : { status: "done" as const };
  });

export const activatePartner = (code: string | null, partnerId: string): Promise<ActivationResult | { status: PartnerRefusal }> =>
  write("activate", code, async (repository, actor) => withManager(repository, (manager) => manager.activate(actor, partnerId)));

export const stopPartner = (code: string | null, partnerId: string, status: "suspended" | "closed", reason: string) =>
  write("stop", code, async (repository, actor) => withManager(repository, (manager) => manager.stop(actor, partnerId, status, reason)));

export const INVITATION_DAYS = 7;
/** Le jeton n'existe que dans cette réponse : seule son empreinte est conservée. Aucun courriel n'est envoyé. */
export const invitePartner = (code: string | null, partnerId: string) =>
  write("invite", code, async (repository, actor) => {
    const token = randomBytes(32).toString("base64url");
    const result = await repository.createInvitation(actor, partnerId, invitationHash(token), INVITATION_DAYS);
    return result.outcome === "refused" ? { status: "refused" as const, reason: result.reason } : { status: "invited" as const, token, expiresAt: result.expires_at };
  });

export const revokePartnerAccess = (code: string | null, partnerId: string) =>
  write("revoke access", code, async (repository, actor) => ({ status: "done" as const, outcome: (await repository.revokeAccess(actor, partnerId)).outcome }));

export const decideSales = (code: string | null, partnerId: string, saleIds: string[], decision: SaleDecision, reason: string) =>
  write("decide", code, async (repository, actor) => ({ status: "done" as const, ...(await repository.decide(actor, partnerId, saleIds, decision, reason)) }));

export const recordPayout = (code: string | null, input: PayoutInput): Promise<{ status: "done"; result: PayoutResult } | { status: PartnerRefusal }> =>
  write("payout", code, async (repository, actor) => ({ status: "done" as const, result: await repository.recordPayout(actor, input) }));

/** Rouvre les versements après rapprochement : tout est relu d'abord, et une relecture inachevée n'ouvre rien. */
export const openPayouts = (code: string | null, evidence: string) =>
  write("open payouts", code, async (repository, actor) => {
    const sales = await reconcilePartnerSales(repository, Date.now() + 8_000);
    if (!sales.complete || sales.failed > 0) return { status: "refused" as const, reason: "sales_to_reconcile" };
    const result = await repository.openPayouts(actor, evidence);
    return result.outcome === "refused" ? { status: "refused" as const, reason: result.reason } : { status: "done" as const };
  });

export const settleDebt = (code: string | null, partnerId: string, kind: PartnerSettlementKind, amountCents: number, reason: string) =>
  write("settle debt", code, async (repository, actor) => ({ status: "done" as const, result: await repository.settleDebt(actor, partnerId, kind, amountCents, reason) }));

export const cancelPayout = (code: string | null, payoutId: string, reason: string) =>
  write("cancel payout", code, async (repository, actor) => ({ status: "done" as const, outcome: (await repository.cancelPayout(actor, payoutId, reason)).outcome }));

export const saveSettings = (code: string | null, settings: PartnerSettingsInput) =>
  write("settings", code, async (repository, actor) => { await repository.saveSettings(actor, settings); return { status: "done" as const }; });

export const confirmVatRegime = (code: string | null, rate: number, confirmedOn: string, evidence: string) =>
  write("vat", code, async (repository, actor) => { await repository.confirmVat(actor, rate, confirmedOn, evidence); return { status: "done" as const }; });

/** Relit toutes les ventes et ferme les codes en attente chez Stripe. Sans effet s'il n'y a rien à rattraper. */
export const reconcilePartners = (code: string | null) =>
  write("reconcile", code, async (repository) => {
    const sales = await reconcilePartnerSales(repository, Date.now() + 8_000);
    const codes = (await partnerManagerRuntime(repository)?.closePromotions()) ?? { closed: 0, remaining: 0 };
    return { status: "done" as const, ...sales, codesRemaining: codes.remaining };
  });
