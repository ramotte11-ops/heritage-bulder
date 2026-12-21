"use server";

import { getHeritageActor } from "@/lib/auth/heritage-session";
import { isMediaIdentifier } from "@/lib/media/media-path";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { SupabaseActivationRateLimiter } from "@/lib/adapters/supabase/activation-rate-limiter";
import { SupabasePremiumKeyConversionRepository } from "@/lib/adapters/supabase/premium-key-conversion-repository";
import { heritageTrafficAllowed } from "@/lib/owner/deletion-recovery-gate";
import { createPremiumKeyConversion, type KeyConversionResult } from "@/lib/entitlement/premium-key-conversion";
import { SupabaseEntitlementRepository } from "@/lib/adapters/supabase/entitlement-repository";
import { premiumJournalGate } from "@/lib/premium-journal/runtime";
import { journaledKeyConversionPort } from "@/lib/premium-journal/wiring";
import {
  TERMINAL_NOTICES,
  tributeStage,
  type KeyConversionNotice,
  type KeyConversionView,
} from "@/lib/entitlement/key-conversion-view";

/**
 * Chef 14, 14-T2 — l'unique action serveur du parcours « J'ai une clé ».
 *
 * Le navigateur n'apporte que : l'hommage visé (une affirmation, vérifiée
 * par la base contre le propriétaire de la session), la clé saisie, l'étape
 * (`check` ou `confirm`), la case de confirmation explicite et l'identifiant
 * de tentative fixé à l'affichage de la page. Les identités viennent de la
 * session validée. La clé saisie n'est jamais journalisée ni renvoyée.
 */

function viewOf(result: KeyConversionResult): KeyConversionView {
  switch (result.kind) {
    case "eligible":
      return { step: "confirm", stage: tributeStage(result.state), keyExpiresAt: result.keyExpiresAt, notice: null };
    case "converted":
      return { step: "done", stage: tributeStage(result.state), completeUntil: result.state.completeUntil };
    case "invalid_key":
      return { step: "enter", notice: "invalid_key" };
    case "rate_limited":
      return { step: "enter", notice: "rate_limited" };
    case "unavailable":
      // Réponse perdue : la famille peut réessayer. La tentative garde le même
      // identifiant (fixé par la page) : si la conversion avait eu lieu, elle
      // est confirmée sans seconde consommation.
      return { step: "enter", notice: "unavailable" };
    case "refused": {
      const notice: KeyConversionNotice = result.reason;
      return TERMINAL_NOTICES.has(notice) ? { step: "stopped", notice } : { step: "enter", notice };
    }
  }
}

export async function keyConversionAction(
  memorialId: string,
  attemptId: string,
  _previous: KeyConversionView,
  formData: FormData,
): Promise<KeyConversionView> {
  const intent = formData.get("intent");
  const rawKey = String(formData.get("activationKey") ?? "").trim();
  if (!isMediaIdentifier(memorialId) || (intent !== "check" && intent !== "confirm")) {
    return { step: "stopped", notice: "refused" };
  }
  if (rawKey === "") return { step: "enter", notice: "missing_key" };

  let actor;
  try {
    actor = await getHeritageActor();
  } catch {
    return { step: "enter", notice: "unavailable" };
  }
  if (actor.audience !== "owner") return { step: "stopped", notice: "refused" };

  const client = createServiceRoleSupabaseClient();
  const conversion = new SupabasePremiumKeyConversionRepository(client);
  // S2 — avec le journal Premium, la consommation passe par la preuve durable préalable.
  const journal = premiumJournalGate();
  const entitlements = new SupabaseEntitlementRepository(client);
  const service = createPremiumKeyConversion({
    port: journal
      ? journaledKeyConversionPort(conversion, async (hash) => (await entitlements.findByActivationKeyHash(hash))?.id ?? null, journal)
      : conversion,
    rateLimiter: new SupabaseActivationRateLimiter(client),
    trafficAllowed: () => heritageTrafficAllowed(),
  });
  const identity = { ownerId: actor.owner.id, authUserId: actor.identity.id };

  if (intent === "check") {
    return viewOf(await service.preview(identity, memorialId, rawKey));
  }
  if (formData.get("confirmTarget") !== memorialId) {
    // La confirmation explicite porte l'identifiant de CET hommage : une
    // case non cochée, ou cochée pour un autre écran, ne consomme rien.
    const preview = await service.preview(identity, memorialId, rawKey);
    const view = viewOf(preview);
    return view.step === "confirm" ? { ...view, notice: "confirmation_required" } : view;
  }
  return viewOf(await service.convert(identity, memorialId, rawKey, attemptId));
}
