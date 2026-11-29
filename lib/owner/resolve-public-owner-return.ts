import "server-only";

import { authorizeMemorialForRequest } from "@/lib/auth/heritage-session";

/**
 * Resolves the private family-space destination for a published memorial.
 *
 * The memorial id comes from the validated public-read RPC, but remains only
 * a claim until the existing request authorization boundary compares its real
 * owner with the Owner resolved from Supabase Auth's server-validated user.
 * No actor or owner id can be supplied by the caller.
 *
 * Every uncertain outcome fails closed. In particular, an absent/expired
 * session, a signed-in non-owner, a missing Owner row, or an unavailable
 * authorization backend all produce the same `null`: no control is rendered.
 */
export async function resolvePublicOwnerReturnHref(memorialId: string): Promise<string | null> {
  try {
    const access = await authorizeMemorialForRequest(memorialId);
    if (access.status !== "granted") return null;

    // `/owner` already validates `?hommage=` against the signed-in family's
    // own list before selecting it. Using the verified id preserves the
    // tribute selection without adding state or infrastructure.
    return `/owner?hommage=${encodeURIComponent(access.memorialId)}`;
  } catch {
    // Authorization failures must never become a visible hint, and the log
    // deliberately contains no memorial, owner, auth-user or e-mail data.
    console.error("Public memorial: owner return authorization unavailable");
    return null;
  }
}
