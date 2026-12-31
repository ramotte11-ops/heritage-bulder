import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLanguage, type Language } from "@/config/languages";
import { CommercePage } from "@/components/commerce/CommercePage";
import { PartnerLink } from "@/components/partners/PartnerLink";
import { translate } from "@/lib/i18n/translate";
import { partnersEnabled } from "@/lib/partners/config";
import { normalizePartnerCode } from "@/lib/partners/offer";
import { partnerRepositoryRuntime } from "@/lib/partners/runtime";
import { followPartnerLinkAction } from "./actions";

/**
 * INFLUENCE-01 — l'arrivée d'une personne venue par le lien d'un partenaire.
 *
 * L'ouvrir n'écrit rien : ni cookie, ni ligne, ni compteur. Le choix « avec
 * cette remise » dépose le seul code. La relation commerciale est dite.
 * Programme fermé : page introuvable.
 */
export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function PartnerLinkPage({ params, searchParams }: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ langue?: string | string[] }>;
}) {
  if (!partnersEnabled()) notFound();
  const query = await searchParams;
  const language: Language = typeof query.langue === "string" && isLanguage(query.langue) ? query.langue : "fr";
  const code = normalizePartnerCode((await params).code);
  let read: Awaited<ReturnType<NonNullable<ReturnType<typeof partnerRepositoryRuntime>>["code"]>> | null = null;
  try {
    read = code === null ? null : (await partnerRepositoryRuntime()?.code(code)) ?? null;
  } catch {
    console.error("Partner link could not be read.");
  }
  const partner = read?.outcome === "valid" ? { code: read.code, name: read.display_name, discountBasisPoints: read.discount_basis_points, days: read.referral_days } : null;
  return (
    <CommercePage language={language} ambiance="light">
      <title>{translate(language, "partnerLink.pageTitle")}</title>
      <PartnerLink language={language} partner={partner}
        follow={partner && { create: followPartnerLinkAction.bind(null, partner.code, "create"), space: followPartnerLinkAction.bind(null, partner.code, "space") }} />
    </CommercePage>
  );
}
