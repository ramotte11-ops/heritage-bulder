import Link from "@/components/navigation/IntentLink";
import commerce from "@/components/commerce/commerce-page.module.css";
import { StageIntro } from "@/components/builder/preview/publication/publication-parts";
import { surfaceClass } from "@/components/builder/preview/publication/publication-surface";
import surface from "@/components/builder/preview/publication/publication.module.css";
import type { Language } from "@/config/languages";
import type { TranslationKey } from "@/lib/i18n/keys";
import { translate, translateWith } from "@/lib/i18n/translate";
import { percentText } from "@/lib/partners/offer";

/** INFLUENCE-01 — l'accueil d'un lien partenaire. `partner` null : code inconnu ou fermé, la création reste ouverte. */
export function PartnerLink({ language, partner, follow }: {
  language: Language;
  partner: { code: string; name: string; discountBasisPoints: number; days: number } | null;
  follow: { create: () => Promise<void>; space: () => Promise<void> } | null;
}) {
  const t = (key: TranslationKey) => translate(language, key);
  const primary = `${surface.primary} ${commerce.primaryAction}`;
  const text = partner && { code: partner.code, name: partner.name, percent: percentText(partner.discountBasisPoints, language), days: String(partner.days) };
  return (
    <section className={surfaceClass(surface.invite)} data-ambiance="light" aria-labelledby="partner-link-title" data-partner-link={partner ? "valid" : "gone"}>
      <div className={surface.inviteInner}>
        <StageIntro
          eyebrow={text ? translateWith(language, "partnerLink.eyebrow", text) : "HERITAGE HOMMAGE"}
          title={t(text ? "partnerLink.title" : "partnerLink.goneTitle")}
          lede={text ? translateWith(language, "partnerLink.text", text) : t("partnerLink.goneText")}
          titleId="partner-link-title"
        />
        {text && follow ? (
          <>
            <div className={`${surface.inviteActions} ${commerce.actions}`}>
              <form action={follow.create}><button className={primary}>{t("partnerLink.start")}</button></form>
              <form action={follow.space}><button className={`${surface.ghost} ${commerce.secondaryAction}`}>{t("partnerLink.space")}</button></form>
            </div>
            <p className={surface.actionNote}>{translateWith(language, "partnerLink.cookie", text)}</p>
            {/* Refuser le dépôt est aussi simple que l'accepter : simple lien, rien n'est écrit. */}
            <p className={surface.actionNote}><Link href="/creer">{t("partnerLink.without")}</Link></p>
            <p className={surface.actionNote}>{translateWith(language, "partnerLink.disclosure", text)}</p>
          </>
        ) : (
          <div className={`${surface.inviteActions} ${commerce.actions}`}>
            <Link className={primary} href="/creer">{t("partnerLink.goneStart")}</Link>
          </div>
        )}
      </div>
    </section>
  );
}
