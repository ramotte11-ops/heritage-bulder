import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PartnerFrame } from "@/components/partners/PartnerFrame";
import { PartnerSignIn } from "@/components/partners/PartnerSignIn";
import styles from "@/components/partners/partner-space.module.css";
import { partnersEnabled } from "@/lib/partners/config";
import { partnerSignInAction } from "../actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Connexion partenaire · HERITAGE HOMMAGE", robots: { index: false, follow: false } };

export default function PartnerSignInPage() {
  if (!partnersEnabled()) notFound();
  return (
    <PartnerFrame>
      <section className={styles.panel}>
        <h1>Votre espace partenaire</h1>
        <p>Pour protéger vos résultats, chaque connexion se fait avec un code reçu par e-mail. Aucun mot de passe à retenir.</p>
        <PartnerSignIn action={partnerSignInAction} />
      </section>
    </PartnerFrame>
  );
}
