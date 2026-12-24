import type { SupabaseClient } from "@supabase/supabase-js";
import { COMMERCE_PRICE_MANAGE_CAPABILITY, recentSecondFactor } from "@/lib/admin/price-access";
import { COMMERCE_READ_CAPABILITY } from "@/lib/commerce/admin/admin-reads";

/**
 * SERVER ONLY. Double authentification native de Supabase (TOTP) pour le
 * compte administrateur. Aucun secret n'est stocké ni journalisé ici : la
 * clé d'inscription ne fait que passer de Supabase au navigateur.
 *
 * Secours : deux applications au plus, l'une ou l'autre ouvre la session.
 * La dernière ne se retire jamais depuis le site ; si les deux sont perdues,
 * la remise à zéro se fait côté Supabase et retire aussi les droits
 * commerciaux (supabase/operations/chef10_secours_double_authentification.sql).
 */

type Auth = SupabaseClient["auth"];
export type SecondFactorCheck = "verified" | "refused" | "rate_limited" | "no_factor" | "unavailable";

export const SECOND_FACTOR_MESSAGES = {
  refused: "Le code n’a pas été accepté. Réessayez avec le code affiché sur votre application.",
  rate_limited: "Trop de tentatives. Patientez quelques minutes avant de réessayer.",
  no_factor: "Aucune application d’authentification n’est encore enregistrée pour ce compte.",
  unavailable: "La vérification est momentanément indisponible.",
} as const;

export const FACTOR_NAMES = ["Appareil principal", "Appareil de secours"] as const;
export const CODE = /^\d{6}$/;

const failureOf = (error: { status?: number }): "refused" | "rate_limited" | "unavailable" =>
  error.status === 429 ? "rate_limited" : error.status !== undefined && error.status >= 500 ? "unavailable" : "refused";

/** Le code de n'importe laquelle des applications enregistrées ; la session passe alors en AAL2. */
export async function verifySecondFactor(auth: Auth, code: string): Promise<SecondFactorCheck> {
  const factors = await auth.mfa.listFactors();
  if (factors.error) return "unavailable";
  const verified = factors.data.totp.filter(({ status }) => status === "verified");
  if (verified.length === 0) return "no_factor";
  for (const { id } of verified) {
    const { error } = await auth.mfa.challengeAndVerify({ factorId: id, code });
    if (!error) return "verified";
    const failure = failureOf(error);
    if (failure !== "refused") return failure;
  }
  return "refused";
}

export interface SecurityState {
  factors: { id: string; name: string; createdAt: string }[];
  /** Un code a été vérifié dans cette session. */
  elevated: boolean;
  /** … depuis moins de dix minutes : exigé pour ajouter ou retirer un appareil. */
  recent: boolean;
  /** Droits commerciaux portés par le compte (relus en ligne, jamais pris du navigateur). */
  salesAccess: boolean;
}

export async function readSecurityState(auth: Auth): Promise<SecurityState | null> {
  const [claims, identity] = [await auth.getClaims(), await auth.getUser()];
  const user = identity.data.user;
  if (claims.error || !claims.data || identity.error || !user || claims.data.claims.sub !== user.id) return null;
  const { aal, amr } = claims.data.claims;
  const elevated = aal === "aal2";
  const granted: unknown = user.app_metadata.heritage_capabilities;
  return {
    factors: (user.factors ?? []).filter((f) => f.factor_type === "totp" && f.status === "verified")
      .map((f) => ({ id: f.id, name: f.friendly_name || "Appareil", createdAt: f.created_at })),
    elevated,
    recent: elevated && recentSecondFactor(amr, Math.floor(Date.now() / 1000)),
    salesAccess: Array.isArray(granted)
      && [COMMERCE_READ_CAPABILITY, COMMERCE_PRICE_MANAGE_CAPABILITY].every((name) => granted.includes(name)),
  };
}

/** Le premier appareil s'inscrit librement (droits encore absents) ; ensuite, un code récent est exigé. */
const mayManage = (state: SecurityState) => state.factors.length === 0 || state.recent;

export type Enrollment =
  | { status: "started"; factorId: string; qr: string; secret: string }
  | { status: "code_required" | "full" | "unavailable" };

export async function startEnrollment(auth: Auth): Promise<Enrollment> {
  const state = await readSecurityState(auth);
  if (!state) return { status: "unavailable" };
  if (!mayManage(state)) return { status: "code_required" };
  const friendlyName = FACTOR_NAMES.find((name) => !state.factors.some((factor) => factor.name === name));
  if (state.factors.length >= FACTOR_NAMES.length || !friendlyName) return { status: "full" };
  const existing = await auth.mfa.listFactors();
  if (existing.error) return { status: "unavailable" };
  // Une inscription abandonnée garde son nom chez Supabase : elle est effacée avant d'en ouvrir une autre.
  for (const factor of existing.data.all) {
    if (factor.status === "unverified" && (await auth.mfa.unenroll({ factorId: factor.id })).error) return { status: "unavailable" };
  }
  const { data, error } = await auth.mfa.enroll({ factorType: "totp", friendlyName, issuer: "HERITAGE HOMMAGE" });
  if (error) return { status: "unavailable" };
  const svg = data.totp.qr_code.slice(data.totp.qr_code.indexOf(",") + 1);
  return { status: "started", factorId: data.id, secret: data.totp.secret, qr: "data:image/svg+xml;utf8," + encodeURIComponent(svg) };
}

/** Le premier code prouve que l'application est bien enregistrée ; sans lui, l'appareil ne compte pas. */
export async function confirmEnrollment(auth: Auth, factorId: string, code: string): Promise<SecondFactorCheck | "code_required"> {
  const state = await readSecurityState(auth);
  if (!state) return "unavailable";
  if (!mayManage(state)) return "code_required";
  const factors = await auth.mfa.listFactors();
  if (factors.error) return "unavailable";
  if (!factors.data.all.some((f) => f.id === factorId && f.factor_type === "totp" && f.status === "unverified")) return "no_factor";
  const { error } = await auth.mfa.challengeAndVerify({ factorId, code });
  return error ? failureOf(error) : "verified";
}

export async function removeFactor(auth: Auth, factorId: string): Promise<"removed" | "code_required" | "last_factor" | "unavailable"> {
  const state = await readSecurityState(auth);
  if (!state) return "unavailable";
  if (!state.recent) return "code_required";
  if (state.factors.length < 2) return "last_factor";
  if (!state.factors.some(({ id }) => id === factorId)) return "unavailable";
  return (await auth.mfa.unenroll({ factorId })).error ? "unavailable" : "removed";
}
