/** INFLUENCE-01 — états du formulaire de connexion partenaire, partagés avec le navigateur. */
export type PartnerSignInError = "invalid_email" | "invalid_code" | "rate_limited" | "failed" | "invitation_closed" | "account_in_use";
export interface PartnerSignInState {
  step: "email" | "code";
  email: string;
  error?: PartnerSignInError;
  /** Change à chaque code demandé. */
  sentAt?: number;
}
