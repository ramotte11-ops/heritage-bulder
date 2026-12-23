import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";
import { accountAction } from "@/app/auth/actions";
import type { AccountFormState } from "@/lib/auth/account-state";

const ENTRY_STEPS = ["signup", "signin", "forgot"] as const;

/**
 * UX-E — `accountAction`, when the connection drops: the family stays on its
 * form, the address still written, instead of losing it to the error screen.
 *
 * Only the address comes back, in this page's memory: never the password nor
 * the code, which are typed again. A redirection, or a page older than the
 * server, is left to Next.js as before.
 */
export async function durableSaveAction(previous: AccountFormState, formData: FormData): Promise<AccountFormState> {
  try {
    return await accountAction(previous, formData);
  } catch (error) {
    unstable_rethrow(error);
    if (unstable_isUnrecognizedActionError(error)) throw error;
    const email = String(formData.get("email") ?? "").trim();
    const typedTwice = formData.get("emailConfirm");
    return {
      ...previous,
      // The code steps are the server's own; the entry forms are chosen here.
      step: ENTRY_STEPS.find((step) => step === formData.get("intent")) ?? previous.step,
      email,
      notice: undefined,
      // Both fields come back filled with one address: a typo must be told.
      error:
        typedTwice !== null && String(typedTwice).trim().toLowerCase() !== email.toLowerCase()
          ? "emails_differ"
          : "connection_lost",
    };
  }
}
