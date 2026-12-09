"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { verifyAdminCapability, type VerifiedAdmin } from "@/lib/admin/commerce-access";
import {
  abandonPriceChange, cancelPriceActivation, COMMERCE_PRICE_MANAGE_CAPABILITY,
  confirmPriceActivation, inspectPricePointer, prepareAdoptCurrent, preparePriceChange,
  prepareReturnToVersion, priceErrorMessage, readActivePrice, readPriceChange,
  recentSecondFactor, resumePriceActivation, verifyPriceChange,
} from "@/lib/admin/price-access";
import { createServerSupabaseClient } from "@/lib/supabase/server-client";
import type { FormState } from "./action-state";
import { allowedChangeOperations, openIntent, parseTariffAmount, sealIntent, type Intent, type Operation } from "./intent";

const path = "/admin/ventes/tarification";
const versionPath = (id: string) => path + "?" + new URLSearchParams({ version: id });

function blocked(message: string): FormState {
  revalidatePath(path);
  return { mode: "blocked", message };
}

function requestMfa(admin: VerifiedAdmin, next: Extract<Intent, { type: "mfa" }>["next"], message: string, interrupted = false): FormState {
  return { mode: "mfa", token: sealIntent(admin, { type: "mfa", next, interrupted }), message, interrupted };
}

function stillSame(admin: VerifiedAdmin, current: VerifiedAdmin): boolean {
  return admin.userId === current.userId && admin.sessionId === current.sessionId;
}

async function finishMfa(admin: VerifiedAdmin, intent: Extract<Intent, { type: "mfa" }>, token: string, form: FormData): Promise<FormState> {
  const retry = (message: string): FormState => ({ mode: "mfa", token, message, interrupted: intent.interrupted });
  const code = form.get("code");
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return retry("Saisissez les six chiffres de votre application d’authentification.");

  try {
    const { auth } = await createServerSupabaseClient();
    const factors = await auth.mfa.listFactors();
    if (factors.error) return retry("La vérification est momentanément indisponible.");
    const factor = factors.data.totp.find(({ status }) => status === "verified");
    if (!factor) return blocked("Aucune application d’authentification vérifiée n’est disponible pour ce compte.");
    const before = await verifyAdminCapability(COMMERCE_PRICE_MANAGE_CAPABILITY);
    if (before.status !== "granted" || !stillSame(admin, before.admin)) return blocked(priceErrorMessage("reauthorization_revoked"));
    const checked = await auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (checked.error) return retry("Le code n’a pas été accepté. Réessayez avec le code affiché sur votre application.");
  } catch {
    return retry("La vérification est momentanément indisponible.");
  }

  const current = await verifyAdminCapability(COMMERCE_PRICE_MANAGE_CAPABILITY);
  if (current.status !== "granted" || !stillSame(admin, current.admin)) return blocked(priceErrorMessage("reauthorization_revoked"));
  if (!recentSecondFactor(current.admin.amr, Math.floor(Date.now() / 1000))) {
    return retry("La vérification récente n’a pas pu être confirmée.");
  }
  if (intent.next && "operation" in intent.next) {
    return {
      mode: "continue", token: sealIntent(admin, { type: "operation", operation: intent.next.operation }),
      message: "Identité vérifiée. Vous pouvez maintenant poursuivre.",
    };
  }
  if (intent.next) {
    const durable = await readPriceChange(intent.next.versionId);
    if (durable.status !== "ok") return blocked(durable.message);
    return { mode: "review", href: versionPath(durable.data.change.versionId), message: "Identité vérifiée. Consultez l’état enregistré pour poursuivre." };
  }
  return { mode: "review", href: path, message: "Identité vérifiée." };
}

async function runMutation(op: Exclude<Operation, { kind: "inspect" }>) {
  switch (op.kind) {
    case "prepare": return preparePriceChange({ requestId: op.requestId, amountMinor: op.amountMinor! });
    case "reuse": return prepareReturnToVersion({ requestId: op.requestId, versionId: op.versionId, amountMinor: op.amountMinor });
    case "adopt": return prepareAdoptCurrent({ requestId: op.requestId });
    case "verify": return verifyPriceChange(op.versionId);
    case "confirm": return confirmPriceActivation({ versionId: op.versionId, confirmation: op.confirmation });
    case "resume": return resumePriceActivation(op.versionId);
    case "cancel": return cancelPriceActivation(op.versionId);
    case "abandon": return abandonPriceChange({ versionId: op.versionId, reason: "admin_abandoned" });
  }
}

export async function submitTariff(_previous: FormState, form: FormData): Promise<FormState> {
  const gate = await verifyAdminCapability(COMMERCE_PRICE_MANAGE_CAPABILITY);
  if (gate.status !== "granted") return blocked(priceErrorMessage(gate.status));
  const { admin } = gate;
  const token = form.get("intent");
  const intent = openIntent(admin, token);
  if (typeof token !== "string" || !intent) return blocked("Ce formulaire a expiré. Rouvrez la page pour poursuivre.");
  if (intent.type === "mfa") return finishMfa(admin, intent, token, form);
  let op = intent.operation;

  if (op.kind === "inspect") {
    const result = await inspectPricePointer();
    if (result.status !== "ok") return blocked(result.message);
    const messages = {
      coherent: "Le tarif en vigueur correspond au tarif utilisé pour les nouvelles commandes.",
      divergent: "Le tarif en vigueur et le tarif désigné pour les nouvelles commandes diffèrent. Signalez cet écart avant de poursuivre.",
      no_active_price: "Le registre ne contient aucun tarif en vigueur.",
    };
    return { mode: "message", message: messages[result.data.status] };
  }

  if (op.kind === "prepare" && op.amountMinor === undefined) {
    const amountMinor = parseTariffAmount(form.get("amount"));
    if (amountMinor === null) return { mode: "message", message: "Saisissez un montant TTC de 1 à 10 000 €, avec deux décimales au maximum." };
    op = { ...op, amountMinor };
  }

  if ("versionId" in op) {
    const durable = await readPriceChange(op.versionId);
    if (durable.status !== "ok") return blocked(durable.message);
    if (!allowedChangeOperations(durable.data).includes(op.kind)
      || (op.kind === "reuse" && durable.data.change.amountMinor !== op.amountMinor)
      || (op.kind === "confirm" && durable.data.change.confirmation !== op.confirmation)) {
      return { mode: "review", href: versionPath(op.versionId), message: "Le changement a évolué. Consultez son état avant de poursuivre." };
    }
  } else if (op.kind === "adopt") {
    const active = await readActivePrice();
    if (active.status !== "ok") return blocked(active.message);
    if (active.data) return blocked("Un tarif est déjà en vigueur.");
  }

  if ((op.kind === "confirm" || op.kind === "cancel" || op.kind === "abandon") && form.get("ack") !== "yes") {
    return { mode: "message", message: "Cochez la case de confirmation pour poursuivre." };
  }

  // This read-only guard also supplies the scope for the rendered form. The
  // engine independently authorizes the mutation and all of its effects.
  const current = await verifyAdminCapability(COMMERCE_PRICE_MANAGE_CAPABILITY);
  if (current.status !== "granted" || !stillSame(admin, current.admin)) return blocked(priceErrorMessage("reauthorization_revoked"));
  const mfaForUnstarted = () => requestMfa(
    admin, "versionId" in op && op.kind !== "reuse" ? { versionId: op.versionId } : { operation: op },
    priceErrorMessage("reauthentication_required"),
  );
  if (!recentSecondFactor(current.admin.amr, Math.floor(Date.now() / 1000))) return mfaForUnstarted();

  const result = await runMutation(op);
  if (result.status === "reauthentication_required") return mfaForUnstarted();
  if (result.status === "pending" && result.reason === "reauthorization_required") {
    if (result.authorization !== "reauthentication_required") return blocked(result.message);
    const versionId = result.data?.versionId;
    return requestMfa(admin, versionId ? { versionId } : null,
      "Votre vérification d’identité a expiré pendant l’opération. Vérifiez à nouveau votre identité pour consulter l’état enregistré.", true);
  }

  if (result.status === "denied" || result.status === "recovery_locked" || result.status === "unavailable"
    || result.status === "not_configured") {
    return blocked(result.status === "unavailable"
      ? "Le résultat est momentanément indisponible. Consultez le registre avant toute nouvelle action."
      : result.message);
  }
  if (result.status === "refused" || result.status === "not_found") {
    return { mode: "review", href: "versionId" in op ? versionPath(op.versionId) : path, message: result.message };
  }
  if (result.status !== "ok" && result.status !== "pending") return blocked(result.message);

  const versionId = result.status === "ok" ? result.data.change.versionId : result.data?.versionId;
  if (!versionId) return blocked(priceErrorMessage("unavailable"));
  const durable = await readPriceChange(versionId);
  if (durable.status !== "ok") return blocked(durable.message);
  revalidatePath(path);
  if (result.status === "pending") {
    return { mode: "review", href: versionPath(durable.data.change.versionId), message: "L’opération s’est interrompue. Consultez l’état enregistré pour poursuivre." };
  }
  redirect(versionPath(durable.data.change.versionId));
}
