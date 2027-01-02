import type { Metadata } from "next";
import Link from "@/components/navigation/IntentLink";
import { notFound } from "next/navigation";
import { PartnerFrame } from "@/components/partners/PartnerFrame";
import { PartnerSignIn } from "@/components/partners/PartnerSignIn";
import styles from "@/components/partners/partner-space.module.css";
import { partnersEnabled } from "@/lib/partners/config";
import { partnerRepositoryRuntime } from "@/lib/partners/runtime";
import { INVITATION_TOKEN, invitationHash, maskedEmail } from "@/lib/partners/space-session";
import { partnerInvitationAction } from "../../actions";

/**
 * INFLUENCE-01 — l'invitation que la fondatrice a copiée et transmise. Ouvrir
 * le lien ne crée rien et n'ouvre rien : l'accès exige le code envoyé à
 * l'adresse de la fiche. Un lien transféré à quelqu'un d'autre est sans effet.
 */
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Invitation partenaire · HERITAGE HOMMAGE", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function PartnerInvitationPage({ params }: { params: Promise<{ token: string }> }) {
  if (!partnersEnabled()) notFound();
  const { token } = await params;
  let invitation: { outcome: string; display_name?: string; email?: string } = { outcome: "unknown" };
  try {
    if (INVITATION_TOKEN.test(token)) invitation = (await partnerRepositoryRuntime()?.invitation(invitationHash(token))) ?? { outcome: "unavailable" };
  } catch {
    invitation = { outcome: "unavailable" };
  }
  return (
    <PartnerFrame>
      <section className={styles.panel}>
        {invitation.outcome === "open" ? (
          <>
            <h1>Bienvenue {invitation.display_name}</h1>
            <p>HERITAGE HOMMAGE vous invite à rejoindre son programme de partenaires. Votre espace réunit votre code, votre lien, vos ventes et vos commissions.</p>
            <PartnerSignIn action={partnerInvitationAction.bind(null, token)} knownEmail={maskedEmail(invitation.email ?? "")} />
          </>
        ) : invitation.outcome === "used" ? (
          <>
            <h1>Invitation déjà acceptée</h1>
            <p>Votre espace est ouvert. Connectez-vous avec un code reçu par e-mail.</p>
            <Link className={styles.primary} href="/partenaire/connexion">Me connecter</Link>
          </>
        ) : (
          <>
            <h1>{invitation.outcome === "unavailable" ? "Réessayez dans un instant" : "Cette invitation n’est plus utilisable"}</h1>
            <p>{invitation.outcome === "unavailable" ? "L’invitation n’a pas pu être vérifiée." : "Elle a expiré, ou une invitation plus récente l’a remplacée. Demandez-en une nouvelle à HERITAGE."}</p>
          </>
        )}
      </section>
    </PartnerFrame>
  );
}
