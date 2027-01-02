import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PartnerDashboard } from "@/components/partners/PartnerDashboard";
import { PartnerFrame } from "@/components/partners/PartnerFrame";
import styles from "@/components/partners/partner-space.module.css";
import { partnersEnabled } from "@/lib/partners/config";
import { partnerPath } from "@/lib/partners/offer";
import { loadPartnerSpace, SPACE_PAGE_SIZE } from "@/lib/partners/space-session";
import { getSiteUrl } from "@/lib/supabase/site-url";
import { partnerSignOutAction } from "./actions";

/** INFLUENCE-01 — l'espace partenaire : indépendant de l'atelier familial et de l'administration. */
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Espace partenaire · HERITAGE HOMMAGE", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function PartnerSpacePage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  if (!partnersEnabled()) notFound();
  const query = (await searchParams).page;
  const page = typeof query === "string" && /^[1-9]\d{0,3}$/.test(query) ? Number(query) : 1;
  const outcome = await loadPartnerSpace(page);
  if (outcome.status === "visitor" || outcome.status === "code_required") redirect("/partenaire/connexion");
  const signOut = <form action={partnerSignOutAction}><button className={styles.quiet}>Se déconnecter</button></form>;
  return (
    <PartnerFrame action={signOut}>
      {outcome.status === "ready" ? (
        <PartnerDashboard space={outcome.space} page={page} pageSize={SPACE_PAGE_SIZE}
          link={outcome.space.terms ? `${await getSiteUrl()}${partnerPath(outcome.space.terms.code)}` : null} />
      ) : (
        <section className={styles.panel}>
          <h1>{outcome.status === "none" ? "Aucun espace partenaire" : "Espace momentanément indisponible"}</h1>
          <p>{outcome.status === "none"
            ? "Aucun partenariat n’est rattaché à cette adresse. Si vous avez reçu une invitation, ouvrez le lien qu’elle contient."
            : "Vos données n’ont pas pu être lues. Rien n’est perdu : réessayez dans quelques instants."}</p>
        </section>
      )}
    </PartnerFrame>
  );
}
