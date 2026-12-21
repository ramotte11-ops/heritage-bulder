/**
 * Kept out of app/activate/actions.ts on purpose: a "use server" file may
 * only export async functions (Next.js enforces this at build time) —
 * this type and its initial value are plain data, not a Server Action.
 * Same pattern as lib/auth/magic-link-state.ts and
 * lib/admin/admin-mutation-state.ts.
 */
export interface ActivateFormState {
  status: "idle" | "success" | "error";
  message: string;
  /**
   * T2-UX (UX-04) — which of the (already generic) refusals this is, so the
   * page can say it in the family's language. Additive: `message` is unchanged.
   */
  code?: ActivateErrorCode;
}

export type ActivateErrorCode = "missing" | "rateLimited" | "failed" | "etsyUnavailable" | "pending";

export const INITIAL_ACTIVATE_STATE: ActivateFormState = { status: "idle", message: "" };
