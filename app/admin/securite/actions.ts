"use server";

import { redirect, unstable_rethrow } from "next/navigation";
import { requireAdminForRequest } from "@/lib/admin/admin-session";
import {
  CODE, SECOND_FACTOR_MESSAGES, confirmEnrollment, readSecurityState, removeFactor, startEnrollment, verifySecondFactor,
} from "@/lib/admin/second-factor";
import { createServerSupabaseClient } from "@/lib/supabase/server-client";
import type { SecurityFormState } from "./action-state";

const PAGE = "/admin/securite";
const say = (message: string): SecurityFormState => ({ mode: "message", message });
const CODE_FORMAT = "Saisissez les six chiffres de votre application d’authentification.";
const CODE_REQUIRED = "Vérifiez d’abord votre identité avec un code, puis recommencez.";

export async function submitSecurity(previous: SecurityFormState, form: FormData): Promise<SecurityFormState> {
  try {
    if ((await requireAdminForRequest()).status !== "granted") return say("Accès refusé.");
    const { auth } = await createServerSupabaseClient();
    const code = form.get("code");
    const factorId = form.get("factor");

    switch (form.get("op")) {
      case "verify": {
        if (typeof code !== "string" || !CODE.test(code)) return say(CODE_FORMAT);
        const checked = await verifySecondFactor(auth, code);
        if (checked !== "verified") return say(SECOND_FACTOR_MESSAGES[checked]);
        // « gestion » : le code était demandé pour gérer les appareils, on reste ici.
        const direct = form.get("suite") !== "gestion" && (await readSecurityState(auth))?.salesAccess;
        redirect(direct ? "/admin/ventes" : PAGE);
      }
      case "enroll": {
        const started = await startEnrollment(auth);
        if (started.status === "started") {
          return { mode: "enroll", factorId: started.factorId, qr: started.qr, secret: started.secret };
        }
        return say(started.status === "code_required" ? CODE_REQUIRED
          : started.status === "full" ? "Deux appareils sont déjà enregistrés. Retirez-en un pour en ajouter un autre."
          : SECOND_FACTOR_MESSAGES.unavailable);
      }
      case "confirm": {
        const again = (message: string): SecurityFormState => previous.mode === "enroll" ? { ...previous, message } : say(message);
        if (typeof code !== "string" || !CODE.test(code) || typeof factorId !== "string") return again(CODE_FORMAT);
        const checked = await confirmEnrollment(auth, factorId, code);
        if (checked === "code_required") return say(CODE_REQUIRED);
        if (checked === "no_factor") return say("Cette inscription a expiré. Recommencez l’ajout.");
        if (checked !== "verified") return again(SECOND_FACTOR_MESSAGES[checked]);
        redirect(PAGE);
      }
      case "remove": {
        if (form.get("ack") !== "yes" || typeof factorId !== "string") return say("Cochez la case de confirmation pour poursuivre.");
        const removed = await removeFactor(auth, factorId);
        if (removed === "code_required") return say(CODE_REQUIRED);
        if (removed === "last_factor") return say("Le dernier appareil ne peut pas être retiré. Ajoutez d’abord son remplaçant.");
        if (removed !== "removed") return say("Le retrait n’a pas pu être confirmé. Rechargez la page avant de réessayer.");
        redirect(PAGE);
      }
      default:
        return say("Action inconnue.");
    }
  } catch (error) {
    unstable_rethrow(error);
    console.warn("[admin:securite] verification_indisponible");
    return say(SECOND_FACTOR_MESSAGES.unavailable);
  }
}
