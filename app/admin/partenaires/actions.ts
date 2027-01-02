"use server";

import { revalidatePath } from "next/cache";
import {
  activatePartner, cancelPayout, confirmVatRegime, decideSales, invitePartner, openPayouts, reconcilePartners, recordPayout,
  revokePartnerAccess, savePartner, saveSettings, settleDebt, stopPartner, verifyBusiness, type PartnerRefusal,
} from "@/lib/admin/partners-session";
import { basisPoints, cents, isDay, readPartner, readSettings, saleIds, UUID } from "@/lib/partners/admin-input";
import { instant, money } from "@/lib/partners/display";
import { getSiteUrl } from "@/lib/supabase/site-url";
import type { PartnerActionResult } from "./action-state";

/**
 * INFLUENCE-01 — actions de la rubrique Partenaires. Seuls les champs nommés
 * sont lus ; qui demande vient de la session (lib/admin/partners-session.ts).
 */
const refused = (message: string): PartnerActionResult => ({ status: "refused", message });
const done = (message: string, more: Partial<PartnerActionResult> = {}): PartnerActionResult => {
  revalidatePath("/admin/partenaires", "layout");
  return { status: "done", message, ...more };
};

const REFUSALS: Record<PartnerRefusal, PartnerActionResult> = {
  code_required: { status: "code", message: "Pour continuer, saisissez le code affiché par votre application d’authentification." },
  code_refused: { status: "code", message: "Le code n’a pas été accepté. Saisissez les six chiffres affichés par votre application." },
  too_many_codes: { status: "code", message: "Trop de tentatives. Patientez quelques minutes avant de réessayer." },
  denied: refused("Rien n’a été modifié. Cette action demande une session ouverte avec la double authentification et le droit de gestion commerciale."),
  locked: refused("Rien n’a été modifié : une restauration est en cours."),
  unavailable: refused("Rien n’a été modifié : le programme de partenariats, ou son accès à Stripe, n’est pas ouvert dans cet environnement."),
  invalid: refused("Rien n’a été modifié : la demande est incomplète. Vérifiez les champs."),
  failed: refused("La réponse n’est pas arrivée. Rechargez la page pour voir l’état réel avant de recommencer."),
};
const isRefusal = (result: { status: string }): result is { status: PartnerRefusal } => Object.hasOwn(REFUSALS, result.status);

const REASONS: Readonly<Record<string, string>> = {
  code_taken: "Ce code est déjà attribué à un autre partenaire. Choisissez-en un autre.",
  email_taken: "Cette adresse est déjà celle d’un autre partenaire.",
  closed: "Ce partenariat est terminé : il ne peut plus être modifié.",
  unknown_partner: "Ce partenaire n’existe pas.",
  discount_above_cap: "Cette remise dépasse le plafond commercial autorisé pour l’Hommage Premium.",
  vat_unconfirmed: "Activation verrouillée : aucune confirmation fiscale n’est enregistrée. Inscrivez-la dans les réglages, après avis de votre comptable.",
  business_unverified: "Activation verrouillée : confirmez d’abord avoir vérifié l’identité professionnelle du partenaire.",
  business_incomplete: "L’identité professionnelle est incomplète : nom ou raison sociale, numéro d’entreprise et adresse de facturation sont nécessaires.",
  siret_invalid: "Vérifiez le SIRET : quatorze chiffres.",
  payouts_suspended: "Rien n’a été enregistré : les versements sont suspendus tant que vous n’avez pas confirmé le rapprochement avec votre relevé bancaire.",
  sales_to_reconcile: "Les versements restent suspendus : toutes les ventes n’ont pas pu être relues. Relancez l’opération.",
  no_debt: "Ce partenaire n’a plus de solde négatif. Rechargez la page.",
  superseded: "Une autre modification a été enregistrée entre-temps. Rechargez la page.",
  already_linked: "L’accès est déjà ouvert. Retirez-le avant d’inviter une autre personne.",
  code_invalid: "Le code doit contenir de 3 à 24 lettres sans accent, chiffres ou tirets.",
  status: "Cette action n’est pas possible dans l’état actuel du partenariat.",
};
const because = (reason: string) => refused(REASONS[reason] ?? "Rien n’a été modifié. Rechargez la page avant de recommencer.");

const field = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
};
const codeOf = (form: FormData): string | null => field(form, "totp").replace(/\s/g, "") || null;
const partnerOf = (form: FormData): string | null => (UUID.test(field(form, "partnerId")) ? field(form, "partnerId") : null);

export async function savePartnerAction(form: FormData): Promise<PartnerActionResult> {
  const partner = readPartner(form);
  if ("problem" in partner) return refused(partner.problem);
  const partnerId = partnerOf(form);
  const result = await savePartner(codeOf(form), partnerId, partner);
  if (isRefusal(result)) return REFUSALS[result.status];
  if (result.status === "refused") return because(result.reason);
  if (result.verificationLost) return done("Fiche enregistrée. L’identité professionnelle a changé : vérifiez-la de nouveau. Le code déjà actif continue de fonctionner.");
  return done(partnerId === null ? "Partenaire créé." : "Fiche enregistrée. De nouvelles conditions ne s’appliquent qu’après leur activation, et aux seules ventes suivantes.",
    partnerId === null ? { open: `/admin/partenaires/${result.partnerId}` } : {});
}

export async function verifyBusinessAction(form: FormData): Promise<PartnerActionResult> {
  const partnerId = partnerOf(form);
  if (partnerId === null) return REFUSALS.invalid;
  if (field(form, "checked") !== "yes") return refused("Cochez la case après avoir contrôlé vous-même ces informations.");
  if (field(form, "evidence").length < 3) return refused("Indiquez ce que vous avez consulté : cela reste dans l’historique.");
  const result = await verifyBusiness(codeOf(form), partnerId, field(form, "evidence"));
  if (isRefusal(result)) return REFUSALS[result.status];
  return result.status === "refused" ? because(result.reason) : done("Vérification enregistrée.");
}

export async function activatePartnerAction(form: FormData): Promise<PartnerActionResult> {
  const partnerId = partnerOf(form);
  if (partnerId === null) return REFUSALS.invalid;
  const result = await activatePartner(codeOf(form), partnerId);
  if (isRefusal(result)) return REFUSALS[result.status];
  switch (result.status) {
    case "active": return done("Le code est actif. Ces conditions s’appliquent aux prochaines ventes.");
    case "unchanged": return done("Ces conditions étaient déjà actives.");
    case "refused": return because(result.reason);
    default:
      revalidatePath("/admin/partenaires", "layout");
      return refused({
        provider_unreachable: "Stripe n’a pas répondu. Rien n’est perdu : relancez l’activation, elle reprendra où elle s’est arrêtée.",
        code_taken_at_provider: "Ce code existe déjà dans votre compte Stripe, hors de HERITAGE. Choisissez un autre code.",
        provider_refused: "Stripe a refusé la création du code. Vérifiez les droits de la clé Stripe, puis relancez.",
        provider_mismatch: "Le code trouvé chez Stripe ne correspond pas aux conditions préparées. Il n’a pas été activé.",
      }[result.reason]);
  }
}

export async function stopPartnerAction(form: FormData): Promise<PartnerActionResult> {
  const partnerId = partnerOf(form);
  const status = field(form, "status");
  if (partnerId === null || (status !== "suspended" && status !== "closed")) return REFUSALS.invalid;
  if (field(form, "reason").length < 3) return refused("Indiquez un motif : il reste dans l’historique.");
  const result = await stopPartner(codeOf(form), partnerId, status, field(form, "reason"));
  if (isRefusal(result)) return REFUSALS[result.status];
  if (result.status === "refused") return because(result.reason);
  const text = status === "suspended" ? "Partenariat suspendu : le code n’accepte plus de nouvelle vente." : "Partenariat terminé. L’historique et les commissions acquises sont conservés.";
  return done(result.remaining > 0 ? `${text} Stripe n’a pas confirmé la fermeture du code : utilisez « Relire les ventes » pour la relancer.` : text);
}

export async function invitePartnerAction(form: FormData): Promise<PartnerActionResult> {
  const partnerId = partnerOf(form);
  if (partnerId === null) return REFUSALS.invalid;
  const result = await invitePartner(codeOf(form), partnerId);
  if (isRefusal(result)) return REFUSALS[result.status];
  if (result.status === "refused") return because(result.reason);
  const link = `${await getSiteUrl()}/partenaire/invitation/${result.token}`;
  return done("Invitation prête. Aucun e-mail n’a été envoyé : copiez ce message et transmettez-le vous-même. Il ne sera plus affiché.", {
    copy: `Bonjour,\n\nHERITAGE HOMMAGE vous invite à rejoindre son programme de partenaires. Votre espace personnel réunit votre code, votre lien, vos ventes et vos commissions.\n\nPour l’ouvrir :\n${link}\n\nCe lien vous est réservé et reste valable jusqu’au ${instant(result.expiresAt)}. Un code vous sera demandé : il sera envoyé à l’adresse e-mail que vous nous avez communiquée.\n\nÀ bientôt,\nHERITAGE HOMMAGE`,
  });
}

export async function revokeAccessAction(form: FormData): Promise<PartnerActionResult> {
  const partnerId = partnerOf(form);
  if (partnerId === null) return REFUSALS.invalid;
  const result = await revokePartnerAccess(codeOf(form), partnerId);
  return isRefusal(result) ? REFUSALS[result.status] : done("L’accès à l’espace partenaire est retiré, et toute invitation en cours annulée.");
}

export async function decideSalesAction(form: FormData): Promise<PartnerActionResult> {
  const partnerId = partnerOf(form);
  const decision = field(form, "decision");
  const ids = saleIds(form);
  if (partnerId === null || (decision !== "validate" && decision !== "reject" && decision !== "restore")) return REFUSALS.invalid;
  if (ids.length === 0) return refused("Sélectionnez au moins une vente.");
  const reason = field(form, "reason");
  if (reason.length < 3) return refused("Indiquez un motif : il reste dans l’historique.");
  const result = await decideSales(codeOf(form), partnerId, ids, decision, reason);
  if (isRefusal(result)) return REFUSALS[result.status];
  const verb = { validate: "validée", reject: "écartée", restore: "rétablie" }[decision];
  const plural = result.done > 1 ? "s" : "";
  return done(`${result.done} vente${plural} ${verb}${plural}.${result.skipped > 0 ? ` ${result.skipped} inchangée${result.skipped > 1 ? "s" : ""} : déjà traitée, annulée, ou retenue par un remboursement ou une contestation.` : ""}`);
}

export async function recordPayoutAction(form: FormData): Promise<PartnerActionResult> {
  const partnerId = partnerOf(form);
  const requestId = field(form, "requestId");
  const amount = cents(field(form, "amount"));
  const paidOn = field(form, "paidOn");
  const reference = field(form, "reference");
  const recovered = field(form, "recovered") === "yes";
  if (partnerId === null || !UUID.test(requestId)) return REFUSALS.invalid;
  if (saleIds(form).length === 0) return refused("Sélectionnez les commissions réglées par ce virement.");
  if (amount === null || amount === 0) return refused("Vérifiez le montant viré.");
  if (!isDay(paidOn)) return refused("Indiquez la date du virement.");
  if (reference.length < 3) return refused("Indiquez la référence du virement ou du justificatif.");
  if (field(form, "statement") !== "yes") return refused("Comparez d’abord avec votre relevé bancaire, puis cochez la case de confirmation.");
  const answer = await recordPayout(codeOf(form), { requestId, partnerId, saleIds: saleIds(form), amountCents: amount, paidOn, reference, note: field(form, "note") || null, recovered });
  if (isRefusal(answer)) return REFUSALS[answer.status];
  const { result } = answer;
  if (result.outcome === "recorded") return done(result.replayed ? "Ce versement était déjà enregistré : il ne l’a pas été une seconde fois." : `Versement de ${money(amount)} enregistré.`);
  switch (result.reason) {
    case "below_threshold": return refused(`Le solde n’atteint pas ${money(result.expected_cents ?? 0)} : il est reporté au mois suivant. Rien n’a été enregistré.`);
    case "amount_changed": if (recovered) return refused(`Ces ventes ne peuvent pas expliquer un virement de ${money(amount)} : leur maximum est de ${money(result.expected_cents ?? 0)}. Rien n’a été enregistré : vérifiez la sélection.`); return refused(`Le montant dû pour cette sélection est de ${money(result.expected_cents ?? 0)}. Rien n’a été enregistré : vérifiez le virement, ou la sélection.`);
    case "reference_already_recorded": return refused("Un versement porte déjà cette référence pour ce partenaire. Rien n’a été enregistré.");
    case "selection_changed": return refused("Une des commissions sélectionnées a changé depuis l’affichage. Rechargez la page.");
    case "request_already_used": return refused("Cet enregistrement a déjà été traité. Rechargez la page.");
    default: return because(result.reason);
  }
}

export async function openPayoutsAction(form: FormData): Promise<PartnerActionResult> {
  if (field(form, "checked") !== "yes") return refused("Cochez la case après avoir comparé les virements avec votre relevé bancaire.");
  if (field(form, "evidence").length < 3) return refused("Indiquez ce que vous avez comparé : cela reste dans l’historique.");
  const result = await openPayouts(codeOf(form), field(form, "evidence"));
  if (isRefusal(result)) return REFUSALS[result.status];
  return result.status === "refused" ? because(result.reason) : done("Rapprochement enregistré : les versements sont ouverts.");
}

export async function settleDebtAction(form: FormData): Promise<PartnerActionResult> {
  const partnerId = partnerOf(form);
  const kind = field(form, "kind");
  const amount = cents(field(form, "amount"));
  if (partnerId === null || (kind !== "waiver" && kind !== "repayment") || amount === null || amount === 0) return REFUSALS.invalid;
  if (field(form, "reason").length < 3) return refused("Indiquez un motif ou la référence reçue : il reste dans l’historique.");
  const answer = await settleDebt(codeOf(form), partnerId, kind, amount, field(form, "reason"));
  if (isRefusal(answer)) return REFUSALS[answer.status];
  const { result } = answer;
  if (result.outcome === "settled") return done(kind === "waiver" ? `Renonciation à ${money(result.amount_cents)} enregistrée.` : `Remboursement de ${money(result.amount_cents)} par le partenaire enregistré.`);
  return result.reason === "amount_changed" ? refused(`Le solde négatif est désormais de ${money(result.expected_cents ?? 0)}. Rien n’a été enregistré : rechargez la page.`) : because(result.reason);
}

export async function cancelPayoutAction(form: FormData): Promise<PartnerActionResult> {
  const payoutId = field(form, "payoutId");
  if (!UUID.test(payoutId)) return REFUSALS.invalid;
  if (field(form, "reason").length < 3) return refused("Indiquez un motif : il reste dans l’historique.");
  const result = await cancelPayout(codeOf(form), payoutId, field(form, "reason"));
  return isRefusal(result) ? REFUSALS[result.status] : done("Enregistrement annulé. Il reste visible dans l’historique, et les commissions sont de nouveau à verser.");
}

export async function saveSettingsAction(form: FormData): Promise<PartnerActionResult> {
  const settings = readSettings(form);
  if (settings === null) return refused("Vérifiez les valeurs saisies.");
  const result = await saveSettings(codeOf(form), settings);
  return isRefusal(result) ? REFUSALS[result.status] : done("Réglages enregistrés. Les partenaires existants gardent leurs conditions.");
}

export async function confirmVatAction(form: FormData): Promise<PartnerActionResult> {
  const rate = basisPoints(field(form, "rate"));
  if (rate === null || rate > 3000) return refused("Indiquez un taux entre 0 et 30.");
  if (!isDay(field(form, "confirmedOn"))) return refused("Indiquez la date de la confirmation reçue.");
  if (field(form, "evidence").length < 3) return refused("Indiquez qui a confirmé ce régime, et par quel document.");
  const result = await confirmVatRegime(codeOf(form), rate, field(form, "confirmedOn"), field(form, "evidence"));
  return isRefusal(result) ? REFUSALS[result.status] : done("Confirmation fiscale enregistrée. Ce régime s’applique aux ventes à venir ; les ventes passées ne changent pas.");
}

export async function reconcileAction(form: FormData): Promise<PartnerActionResult> {
  const result = await reconcilePartners(codeOf(form));
  if (isRefusal(result)) return REFUSALS[result.status];
  const lines = [result.recorded === 0 ? "Toutes les commissions étaient à jour." : `${result.recorded} vente${result.recorded > 1 ? "s" : ""} mise${result.recorded > 1 ? "s" : ""} à jour.`];
  if (result.validated > 0) lines.push(`${result.validated} commission${result.validated > 1 ? "s" : ""} arrivée${result.validated > 1 ? "s" : ""} à échéance et validée${result.validated > 1 ? "s" : ""}.`);
  if (!result.complete) lines.push("La relecture n’est pas terminée : relancez-la.");
  if (result.failed > 0) lines.push(`${result.failed} vente${result.failed > 1 ? "s" : ""} n’${result.failed > 1 ? "ont" : "a"} pas pu être relue${result.failed > 1 ? "s" : ""}.`);
  if (result.codesRemaining > 0) lines.push(`${result.codesRemaining} ancien code reste à fermer chez Stripe.`);
  return done(lines.join(" "));
}
