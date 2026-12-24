import { unstable_rethrow } from "next/navigation";
import { isHeritageAdmin } from "@/lib/auth/heritage-admin";
import {
  COMMERCE_READ_CAPABILITY,
  type CommerceAdminContext,
  type CommerceAdminReads,
} from "@/lib/commerce/admin/admin-reads";
import { commerceAdminReadsRuntime } from "@/lib/commerce/admin/runtime";
import type { NetlifyRuntime } from "@/lib/owner/netlify-deletion-register";
import { heritageTrafficAllowed } from "@/lib/owner/deletion-recovery-gate";
import { createServerSupabaseClient } from "@/lib/supabase/server-client";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const NIL_UUID = "00000000-0000-0000-0000-000000000000";
const CAPABILITIES_KEY = "heritage_capabilities";

export type Blocked = { status: "denied" } | { status: "recovery_locked" } | { status: "unavailable" };
type Gate = Blocked | { status: "granted"; context: CommerceAdminContext };

/**
 * Hosted access: only the published production deploy of the HERITAGE Netlify
 * project (same proof as the deletion register), with a declared commerce
 * environment and the project's own Supabase Auth as the single issuer.
 */
function hostedAuthIssuer(): string | null {
  const { NODE_ENV, HERITAGE_COMMERCE_ENVIRONMENT: environment, HERITAGE_DELETION_BLOBS_SITE: site,
    NEXT_PUBLIC_SUPABASE_URL: url } = process.env;
  const context = (globalThis as { Netlify?: NetlifyRuntime }).Netlify?.context;
  if (NODE_ENV !== "production" || (environment !== "test" && environment !== "live")
    || !site || context?.site?.id !== site
    || context.deploy?.context !== "production" || context.deploy.published !== true
    || !/^https:\/\/[a-z0-9]{20}\.supabase\.co\/?$/.test(url ?? "")) return null;
  return new URL(url!).origin + "/auth/v1";
}

/** Development: a loopback test database only. */
function localTestAuthIssuer(): string | null {
  if (process.env.NODE_ENV !== "development" || process.env.CONTEXT === "production"
    || process.env.HERITAGE_COMMERCE_ENVIRONMENT !== "test") return null;
  try {
    const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !url.port
      || url.pathname !== "/" || url.username || url.password || url.search || url.hash) return null;
    return url.origin + "/auth/v1";
  } catch {
    return null;
  }
}

/** Verified server-side facts about the caller, once every check has passed. */
export interface VerifiedAdmin {
  readonly userId: string;
  readonly sessionId: string;
  /** Signed `amr` claim of the verified JWT (methods and their timestamps). */
  readonly amr: unknown;
}

type IdentityGate = Blocked | { status: "granted"; admin: VerifiedAdmin };

/**
 * Shared server-side verification: loopback test or published production, recovery barrier,
 * JWT verified (AAL2, unexpired, well-formed), session checked online, Heritage
 * admin with a verified factor, and the named capability in app_metadata.
 * Never trusts a browser-provided identity or capability.
 */
export async function verifyAdminCapability(capability: string): Promise<IdentityGate> {
  const issuer = localTestAuthIssuer() ?? hostedAuthIssuer();
  if (!issuer) return { status: "denied" };
  if (!heritageTrafficAllowed()) return { status: "recovery_locked" };

  try {
    const { auth } = await createServerSupabaseClient();
    // The cookie supplies one token candidate. Its user object is never authority.
    const session = await auth.getSession();
    const token = session.data.session?.access_token;
    if (session.error || !token) return { status: "denied" };

    const verified = await auth.getClaims(token);
    const claims = verified.data?.claims;
    if (verified.error || !claims || claims.iss !== issuer || claims.aud !== "authenticated"
      || claims.role !== "authenticated" || claims.is_anonymous === true || claims.client_id !== undefined
      || claims.aal !== "aal2" || !Number.isSafeInteger(claims.exp) || claims.exp <= Date.now() / 1000
      || typeof claims.sub !== "string" || !UUID.test(claims.sub)
      || typeof claims.session_id !== "string" || !UUID.test(claims.session_id)
      || claims.session_id === NIL_UUID) return { status: "denied" };

    // Auth checks the same JWT online, including existence of its session.
    // JWKS verification alone would accept a revoked session up to JWT expiry.
    const identity = await auth.getUser(token);
    const user = identity.data.user;
    if (identity.error || !user || user.id !== claims.sub || user.is_anonymous
      || !isHeritageAdmin(user) || !user.factors?.some(({ status }) => status === "verified")) {
      return { status: "denied" };
    }
    // 10-C.2-R1 — compte désactivé : une interdiction en cours (ou illisible) refuse tout.
    if (user.banned_until !== undefined && user.banned_until !== null && user.banned_until !== "") {
      const until = Date.parse(user.banned_until);
      if (!Number.isFinite(until) || until > Date.now()) return { status: "denied" };
    }
    const metadata: Record<string, unknown> = user.app_metadata;
    const capabilities = metadata[CAPABILITIES_KEY];
    if (!Object.hasOwn(metadata, CAPABILITIES_KEY) || !Array.isArray(capabilities)
      || !capabilities.includes(capability)) return { status: "denied" };

    return { status: "granted", admin: { userId: user.id, sessionId: claims.session_id, amr: claims.amr } };
  } catch (error) {
    unstable_rethrow(error);
    console.warn("[admin:commerce] autorisation_indisponible");
    return { status: "unavailable" };
  }
}

export async function authorizeCommerceAdmin(): Promise<Gate> {
  const gate = await verifyAdminCapability(COMMERCE_READ_CAPABILITY);
  if (gate.status !== "granted") return gate;
  return {
    status: "granted",
    context: { adminAuthUserId: gate.admin.userId, capabilities: [COMMERCE_READ_CAPABILITY] },
  };
}

/** Every read obtains new authorization. The route's gate and its context are never reused here. */
export async function readCommerce<Result extends { status: string }>(
  read: (runtime: CommerceAdminReads, context: CommerceAdminContext) => Promise<Result>,
): Promise<Result | Blocked> {
  const gate = await authorizeCommerceAdmin();
  if (gate.status !== "granted") return gate;

  try {
    const runtime = commerceAdminReadsRuntime();
    if (!runtime) return { status: "unavailable" };
    const result = await read(runtime, gate.context);
    if (result.status === "unavailable") console.warn("[admin:commerce] lecture_indisponible");
    return result;
  } catch (error) {
    unstable_rethrow(error);
    console.warn("[admin:commerce] lecture_indisponible");
    return { status: "unavailable" };
  }
}
