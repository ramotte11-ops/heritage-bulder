import { redirect } from "next/navigation";

/**
 * The root of the app is a way in, not a page (S2, reserve R-3): it leads to
 * « Mon espace famille », which itself asks a visitor to sign in.
 *
 * Kept as a page on purpose: a redirect in next.config.ts would run before
 * proxy.ts, and "/" would no longer answer 503 during a maintenance — the
 * answer the premium journal's operator tool relies on.
 */
export default function HomePage() {
  redirect("/owner");
}
