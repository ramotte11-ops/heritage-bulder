import { notFound } from "next/navigation";
import { AdminShell } from "@/app/admin/_components/AdminShell";
import { PartnerCreateView, PartnerSettingsView, PartnerSheetView, PartnersOverviewView, type PartnerActions } from "@/app/admin/partenaires/PartnerViews";
import { CommercePage } from "@/components/commerce/CommercePage";
import { CompleteOfferPage } from "@/components/commerce/CompleteOfferPage";
import { PartnerDashboard } from "@/components/partners/PartnerDashboard";
import { PartnerLink } from "@/components/partners/PartnerLink";
import { PartnerFrame } from "@/components/partners/PartnerFrame";
import { PartnerSignIn } from "@/components/partners/PartnerSignIn";
import styles from "@/components/partners/partner-space.module.css";
import type { Language } from "@/config/languages";
import { describeCompleteOffer } from "@/lib/memorial/offer/offer-choice";
import { discountedTotal } from "@/lib/partners/offer";
import { DEMO_CARRIED_SPACE, DEMO_DEBT_SHEET, DEMO_DRAFT_SHEET, DEMO_EMPTY_SPACE, DEMO_OVERVIEW, DEMO_SETTINGS, DEMO_SHEET, DEMO_SPACE, DEMO_UNCONFIRMED_SETTINGS } from "./demo-data";
import { pilotApplyCode, pilotCheckout, pilotFollow, pilotPartnerAction, pilotRemoveCode, pilotSignInAction } from "./pilot-actions";

/**
 * INFLUENCE-01 — PILOTE du programme de partenariats, données FICTIVES.
 *
 * Page de DÉVELOPPEMENT (`page.dev.tsx`) : absente de tout build de
 * production. Aucune session, aucune base, aucun Stripe.
 *
 *   /pilote/partenaires?screen=espace|vide|report|lien|lien-ferme|connexion|invitation|admin|admin-ferme|fiche|fiche-dette|fiche-brouillon|nouveau|reglages|reglages-ferme|offre
 *                      &lang=fr|en|es&variant=light|dark&code=1   (offre)
 */
const actions = Object.fromEntries([
  "savePartnerAction", "verifyBusinessAction", "activatePartnerAction", "stopPartnerAction", "invitePartnerAction", "revokeAccessAction", "decideSalesAction",
  "recordPayoutAction", "openPayoutsAction", "settleDebtAction", "cancelPayoutAction", "saveSettingsAction", "confirmVatAction", "reconcileAction",
].map((name) => [name, pilotPartnerAction])) as unknown as PartnerActions;

export default async function PartnersPilotPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const params = await searchParams;
  const today = "2026-12-31";
  switch (params.screen) {
    case "vide":
    case "report":
    case "espace":
      return (
        <PartnerFrame demo action={<button type="button" className={styles.quiet}>Se déconnecter</button>}>
          <PartnerDashboard space={params.screen === "vide" ? DEMO_EMPTY_SPACE : params.screen === "report" ? DEMO_CARRIED_SPACE : DEMO_SPACE} link="https://hommage.exemple/avec/CAMILLE10" page={1} pageSize={50} />
        </PartnerFrame>
      );
    case "connexion":
    case "invitation":
      return (
        <PartnerFrame demo>
          <section className={styles.panel}>
            <h1>{params.screen === "connexion" ? "Votre espace partenaire" : "Bienvenue Camille Exemple"}</h1>
            <p>{params.screen === "connexion"
              ? "Pour protéger vos résultats, chaque connexion se fait avec un code reçu par e-mail. Aucun mot de passe à retenir."
              : "HERITAGE HOMMAGE vous invite à rejoindre son programme de partenaires. Votre espace réunit votre code, votre lien, vos ventes et vos commissions."}</p>
            <PartnerSignIn action={pilotSignInAction} knownEmail={params.screen === "invitation" ? "ca•••••@exemple.fr" : undefined} />
          </section>
        </PartnerFrame>
      );
    case "lien":
    case "lien-ferme":
      return (
        <CommercePage language="fr" ambiance="light">
          <p style={{ margin: 0, padding: "8px 16px", font: "600 13px system-ui, sans-serif", textAlign: "center", color: "#f4f1eb" }}>Pilote INFLUENCE-01 — données fictives.</p>
          <PartnerLink language="fr" partner={params.screen === "lien" ? { code: "CAMILLE10", name: "Camille Exemple", discountBasisPoints: 1000, days: 90 } : null} follow={{ create: pilotFollow, space: pilotFollow }} />
        </CommercePage>
      );
    case "offre": {
      const language: Language = params.lang === "en" || params.lang === "es" ? params.lang : "fr";
      const ambiance = params.variant === "dark" ? "dark" as const : "light" as const;
      const described = describeCompleteOffer({ version: "pv:pilot-11900", amountMinor: 11_900, currency: "EUR", taxIncluded: true, payment: "one_time" }, "checkout");
      const partner = params.code === "1" ? { code: "CAMILLE10", displayName: "Camille Exemple", discountBasisPoints: 1000, totalMinor: discountedTotal(11_900, 1000) } : null;
      return (
        <CommercePage language={language} ambiance={ambiance} spaceHref="/pilote/commerce?screen=cards">
          <p data-pilot-banner style={{ margin: 0, padding: "8px 16px", font: "600 13px system-ui, sans-serif", textAlign: "center", color: "#f4f1eb" }}>Pilote INFLUENCE-01 — données fictives, aucun paiement. Code d’essai : CAMILLE10.</p>
          <CompleteOfferPage language={language} ambiance={ambiance} complete={{ ...described, price: described.price && { ...described.price, partner } }}
            start={pilotCheckout} partnerCode={{ apply: pilotApplyCode, remove: pilotRemoveCode }} neverPublished withdrawn={false} spaceHref="/pilote/commerce?screen=cards" />
        </CommercePage>
      );
    }
    case "admin":
    case "admin-ferme":
      return <AdminShell current="/admin/partenaires" title="Partenaires (démonstration)"><PartnersOverviewView overview={DEMO_OVERVIEW} settings={params.screen === "admin" ? DEMO_SETTINGS : DEMO_UNCONFIRMED_SETTINGS} today={today} actions={actions} /></AdminShell>;
    case "fiche":
    case "fiche-dette":
    case "fiche-brouillon":
      return <AdminShell current="/admin/partenaires" title="Camille Exemple (démonstration)"><PartnerSheetView sheet={params.screen === "fiche" ? DEMO_SHEET : params.screen === "fiche-dette" ? DEMO_DEBT_SHEET : DEMO_DRAFT_SHEET} settings={params.screen === "fiche-brouillon" ? DEMO_UNCONFIRMED_SETTINGS : DEMO_SETTINGS} today={today} site="https://hommage.exemple" page={1} pageSize={50} actions={actions} /></AdminShell>;
    case "nouveau":
      return <AdminShell current="/admin/partenaires" title="Nouveau partenaire (démonstration)"><PartnerCreateView settings={DEMO_SETTINGS} actions={actions} /></AdminShell>;
    case "reglages":
    case "reglages-ferme":
      return <AdminShell current="/admin/partenaires" title="Réglages des partenariats (démonstration)"><PartnerSettingsView settings={params.screen === "reglages" ? DEMO_SETTINGS : DEMO_UNCONFIRMED_SETTINGS} actions={actions} /></AdminShell>;
    default:
      notFound();
  }
}
