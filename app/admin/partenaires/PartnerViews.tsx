import type { ReactNode } from "react";
import Link from "next/link";
import { CopyButton } from "@/components/partners/CopyButton";
import { day, instant, money, PARTNER_STATUS, rate } from "@/lib/partners/display";
import { partnerPath } from "@/lib/partners/offer";
import type { PartnerSettings, PartnerSheet, PartnersOverview, PartnerTotals } from "@/lib/partners/types";
import type * as Actions from "./actions";
import { PartnerFields } from "./PartnerFields";
import { PartnerForm } from "./PartnerForm";
import { PayoutForm } from "./PayoutForm";
import { SalesDecisions } from "./SalesDecisions";
import styles from "./page.module.css";

/**
 * INFLUENCE-01 — les vues de la rubrique Partenaires. Aucune lecture ici : les
 * pages gardées leur donnent des données déjà autorisées, le pilote de
 * développement des données fictives.
 */
export type PartnerActions = { [Name in keyof typeof Actions]: (typeof Actions)[Name] };

const badge = (status: keyof typeof PARTNER_STATUS) => <span className={styles.badge} data-partner={status}>{PARTNER_STATUS[status]}</span>;
const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;

function Figures({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) {
  return <dl className={styles.figures}>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}
const money4 = (totals: PartnerTotals) => [
  ["Commissions en attente", money(totals.pending_cents)],
  ["Commissions validées", money(totals.validated_cents)],
  ["Commissions versées", money(totals.paid_cents)],
  ["Solde à verser", money(Math.max(0, totals.balance_cents))],
] as const;

function ExportForm({ partnerId, today }: { partnerId?: string; today: string }) {
  return (
    <form className={styles.export} action="/admin/partenaires/export" method="get">
      {partnerId ? <input type="hidden" name="partner" value={partnerId} /> : null}
      <label className={styles.field}>Du<input type="date" name="from" defaultValue={`${today.slice(0, 4)}-01-01`} required /></label>
      <label className={styles.field}>Au<input type="date" name="to" defaultValue={today} required /></label>
      <button className={styles.secondary}>Exporter pour la comptabilité</button>
    </form>
  );
}

export function PartnersOverviewView({ overview, settings, today, actions }: { overview: PartnersOverview; settings: PartnerSettings; today: string; actions: PartnerActions }) {
  const { totals, partners, to_reconcile: late, codes_to_close: codes } = overview;
  return (
    <div className={styles.flow}>
      {settings.vat_regimes.length === 0 ? (
        <div className={styles.message} data-tone="alert">
          <p><b>Avant d’activer un partenaire, déclarez votre régime de TVA.</b></p>
          <p>Il sert à calculer le montant hors taxe sur lequel repose chaque commission. <Link href="/admin/partenaires/reglages">Ouvrir les réglages</Link></p>
        </div>
      ) : null}
      {late > 0 || codes > 0 ? (
        <div className={styles.message} data-tone="alert">
          {late > 0 ? <p>{plural(late, "vente attend", "ventes attendent")} la mise à jour de sa commission.</p> : null}
          {codes > 0 ? <p>{plural(codes, "ancien code reste", "anciens codes restent")} à fermer chez Stripe. HERITAGE les refuse déjà.</p> : null}
        </div>
      ) : null}
      <div className={styles.toolbar}>
        <Link className={styles.button} href="/admin/partenaires/nouveau">Nouveau partenaire</Link>
        <Link href="/admin/partenaires/reglages">Réglages du programme</Link>
      </div>
      <section aria-labelledby="synthese" className={styles.stack}>
        <h2 id="synthese">Synthèse</h2>
        <Figures rows={[
          ["Partenaires actifs", totals.active_partners],
          ["Ventes attribuées", totals.sales - totals.cancelled_sales],
          ["Chiffre d’affaires TTC", money(totals.revenue_cents)],
          ["Remises accordées", money(totals.discount_cents)],
          ...money4(totals),
        ]} />
        {totals.deduction_cents > 0 ? <p className={styles.muted}>Le solde tient compte de {money(totals.deduction_cents)} à déduire, après des remboursements ou des contestations.</p> : null}
      </section>
      <section aria-labelledby="liste" className={styles.stack}>
        <h2 id="liste">Partenaires</h2>
        {partners.length === 0 ? <p className={styles.muted}>Aucun partenaire pour le moment.</p> : (
          <table className={styles.table} role="table">
            <thead role="rowgroup"><tr role="row">{["Partenaire", "Statut", "Code", "Ventes", "En attente", "Versé", "Solde à verser", "Espace"].map((title) => <th key={title} role="columnheader" scope="col">{title}</th>)}</tr></thead>
            <tbody role="rowgroup">
              {partners.map((partner) => (
                <tr role="row" key={partner.id}>
                  <td role="cell"><Link href={`/admin/partenaires/${partner.id}`}>{partner.display_name}</Link></td>
                  <td role="cell" data-label="Statut">{badge(partner.status)}</td>
                  <td role="cell" data-label="Code"><span className={styles.codeText}>{partner.code}</span></td>
                  <td role="cell" data-label="Ventes">{partner.totals.sales - partner.totals.cancelled_sales}</td>
                  <td role="cell" data-label="En attente">{money(partner.totals.pending_cents)}</td>
                  <td role="cell" data-label="Versé">{money(partner.totals.paid_cents)}</td>
                  <td role="cell" data-label="Solde à verser"><b>{money(Math.max(0, partner.totals.balance_cents))}</b></td>
                  <td role="cell">{partner.has_access ? "Espace ouvert" : "Espace non ouvert"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section aria-labelledby="comptes" className={styles.card}>
        <h2 id="comptes">Comptabilité et contrôle</h2>
        <ExportForm today={today} />
        <PartnerForm action={actions.reconcileAction} buttons={[{ label: "Relire les ventes", tone: "secondary" }]}>
          <p className={styles.muted}>La relecture recalcule les commissions à partir des paiements vérifiés. Elle ne crée jamais de doublon : utilisez-la après une restauration, ou en cas de doute.</p>
        </PartnerForm>
      </section>
    </div>
  );
}

export function PartnerCreateView({ settings, actions }: { settings: PartnerSettings; actions: PartnerActions }) {
  return (
    <div className={styles.flow}>
      <PartnerForm className={styles.card} action={actions.savePartnerAction} buttons={[{ label: "Créer le partenaire" }]}>
        <p className={styles.muted}>Créer la fiche n’active rien et n’envoie rien. Vous activerez le code, puis préparerez l’invitation, depuis la fiche.</p>
        <PartnerFields settings={settings} />
      </PartnerForm>
    </div>
  );
}

export function PartnerSheetView({ sheet, settings, today, site, page, pageSize, actions }: {
  sheet: PartnerSheet; settings: PartnerSettings; today: string; site: string; page: number; pageSize: number; actions: PartnerActions;
}) {
  const { partner, terms, totals, payable, sales, payouts, invitation } = sheet;
  const partnerId = partner.id;
  const active = terms.find(({ state }) => state === "active") ?? null;
  const changed = active !== null && (active.code !== partner.code || active.discount_basis_points !== partner.discount_basis_points || active.commission_basis_points !== partner.commission_basis_points);
  const closed = partner.status === "closed";
  const link = active ? `${site}${partnerPath(active.code)}` : null;
  const pages = Math.max(1, Math.ceil(totals.sales / pageSize));
  return (
    <div className={styles.flow}>
      <div className={styles.toolbar}>
        <Link href="/admin/partenaires">Tous les partenaires</Link>
        {badge(partner.status)}
        <span className={styles.muted}>{partner.has_access ? "Espace partenaire ouvert" : invitation && !invitation.expired ? `Invitation valable jusqu’au ${instant(invitation.expires_at)}` : "Espace partenaire non ouvert"}</span>
      </div>

      <section className={styles.stack} aria-labelledby="chiffres">
        <h2 id="chiffres">Résultats</h2>
        <Figures rows={[["Ventes attribuées", totals.sales - totals.cancelled_sales], ["Chiffre d’affaires TTC", money(totals.revenue_cents)], ["Remises accordées", money(totals.discount_cents)], ...money4(totals)]} />
        {totals.balance_cents < 0 ? <p className={styles.muted}>{money(-totals.balance_cents)} seront déduits des prochaines commissions.</p> : null}
      </section>

      <section className={styles.card} aria-labelledby="conditions">
        <h2 id="conditions">Code, lien et conditions</h2>
        {active && link ? (
          <dl className={styles.pairs}>
            <div><dt>Code</dt><dd><b className={styles.codeText}>{active.code}</b> <CopyButton className={styles.copy} value={active.code} label="Copier le code" /></dd></div>
            <div><dt>Lien</dt><dd><span>{link.replace(/^https?:\/\//, "")}</span> <CopyButton className={styles.copy} value={link} label="Copier le lien" /></dd></div>
            <div><dt>Remise</dt><dd>{rate(active.discount_basis_points)}</dd></div>
            <div><dt>Commission</dt><dd>{rate(active.commission_basis_points)} du HT encaissé</dd></div>
          </dl>
        ) : <p>{closed ? "Le code n’est plus actif." : `Le code ${partner.code} n’est pas actif : aucune vente ne peut l’utiliser.`}</p>}
        {!closed && (active === null || changed) ? (
          <PartnerForm action={actions.activatePartnerAction} hidden={{ partnerId }} buttons={[{ label: active ? "Appliquer les nouvelles conditions" : "Activer ce code" }]}>
            <p>{changed ? "Conditions préparées" : "Conditions à activer"} : code <b>{partner.code}</b>, remise {rate(partner.discount_basis_points)}, commission {rate(partner.commission_basis_points)}. Elles ne concernent que les ventes à venir ; les ventes passées et les commandes déjà engagées gardent les leurs.</p>
          </PartnerForm>
        ) : null}
        {terms.length > 1 ? (
          <details className={styles.more}><summary>Historique des conditions</summary><ul>
            {terms.map((version) => <li key={version.id}>Version {version.version} : {version.code}, remise {rate(version.discount_basis_points)}, commission {rate(version.commission_basis_points)}.
              {version.activated_at ? ` Active du ${instant(version.activated_at)}${version.retired_at ? ` au ${instant(version.retired_at)}` : " à aujourd’hui"}.` : " Jamais activée."}</li>)}
          </ul></details>
        ) : null}
      </section>

      <section className={styles.stack} aria-labelledby="ventes">
        <h2 id="ventes">Ventes et commissions</h2>
        {sales.length === 0 ? <p className={styles.muted}>Aucune vente attribuée pour le moment.</p> : (
          <>
            <p className={styles.muted}>{settings.validation_delay_days === null ? "Vous validez chaque commission avant de la verser." : `Une commission est validée automatiquement après ${settings.validation_delay_days} jours, sauf remboursement ou contestation.`}</p>
            <SalesDecisions partnerId={partnerId} sales={sales} action={actions.decideSalesAction} />
            {pages > 1 ? <nav className={styles.pagination} aria-label="Pages des ventes">
              {page > 1 ? <Link href={`?page=${page - 1}#ventes`}>Plus récentes</Link> : <span />}<span>Page {page} sur {pages}</span>{page < pages ? <Link href={`?page=${page + 1}#ventes`}>Plus anciennes</Link> : <span />}
            </nav> : null}
          </>
        )}
      </section>

      <section className={styles.card} aria-labelledby="versement">
        <h2 id="versement">Enregistrer un versement</h2>
        {payable.length === 0 ? <p className={styles.muted}>Rien à verser : aucune commission validée n’attend son règlement.</p>
          : <PayoutForm partnerId={partnerId} payable={payable} today={today} action={actions.recordPayoutAction} />}
      </section>

      <section className={styles.stack} aria-labelledby="versements">
        <h2 id="versements">Versements enregistrés</h2>
        {payouts.length === 0 ? <p className={styles.muted}>Aucun versement enregistré.</p> : (
          <ul className={styles.list}>
            {payouts.map((payout) => (
              <li key={payout.id}>
                <div className={styles.line}><b>{money(payout.amount_cents)}</b><span>{day(payout.paid_on)}, {payout.reference}, {plural(payout.sales, "vente", "ventes")}</span>{payout.cancelled_at ? <span className={styles.badge} data-sale="cancelled">Annulé</span> : null}</div>
                {payout.note ? <p className={styles.muted}>{payout.note}</p> : null}
                {payout.cancelled_at ? <p className={styles.muted}>Annulé le {instant(payout.cancelled_at)} : {payout.cancel_reason}</p> : (
                  <details className={styles.more}><summary>Annuler cet enregistrement</summary>
                    <PartnerForm action={actions.cancelPayoutAction} hidden={{ payoutId: payout.id }} buttons={[{ label: "Annuler cet enregistrement", tone: "danger" }]}>
                      <p>À utiliser si le virement n’a pas eu lieu ou a été mal saisi. L’enregistrement reste visible, et ses commissions redeviennent à verser.</p>
                      <label className={styles.field}>Motif<input name="reason" maxLength={300} autoComplete="off" required /></label>
                    </PartnerForm>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
        {totals.sales > 0 || payouts.length > 0 ? <ExportForm partnerId={partnerId} today={today} /> : null}
      </section>

      <section className={styles.card} aria-labelledby="fiche">
        <h2 id="fiche">Coordonnées et prochaines conditions</h2>
        {closed ? <p>{partner.display_name}, {partner.contact_email}</p> : (
          <PartnerForm action={actions.savePartnerAction} hidden={{ partnerId }} buttons={[{ label: "Enregistrer la fiche" }]}><PartnerFields partner={partner} settings={settings} /></PartnerForm>
        )}
      </section>

      <section className={styles.card} aria-labelledby="acces">
        <h2 id="acces">Accès à l’espace partenaire</h2>
        {partner.has_access ? (
          <PartnerForm action={actions.revokeAccessAction} hidden={{ partnerId }} buttons={[{ label: "Retirer l’accès", tone: "danger" }]}>
            <p>Accès ouvert le {instant(partner.access_linked_at!)}. Retirer l’accès ferme l’espace aussitôt ; les commissions acquises ne changent pas.</p>
          </PartnerForm>
        ) : closed ? <p className={styles.muted}>Le partenariat est terminé.</p> : (
          <PartnerForm action={actions.invitePartnerAction} hidden={{ partnerId }} buttons={[{ label: invitation ? "Préparer une nouvelle invitation" : "Préparer l’invitation" }]}>
            <p>Vous obtiendrez un message à copier. Aucun e-mail n’est envoyé. Le lien, valable 7 jours, ne fonctionne qu’avec un code reçu à l’adresse {partner.contact_email}.{invitation ? " Une nouvelle invitation annule la précédente." : ""}</p>
          </PartnerForm>
        )}
      </section>

      {!closed ? (
        <section className={styles.card} aria-labelledby="arret">
          <h2 id="arret">Suspendre ou terminer</h2>
          <PartnerForm action={actions.stopPartnerAction} hidden={{ partnerId }} buttons={[
            ...(partner.status === "active" ? [{ label: "Suspendre", field: ["status", "suspended"], tone: "secondary" } as const] : []),
            { label: "Terminer définitivement", field: ["status", "closed"], tone: "danger" },
          ]}>
            <p>Le code cesse d’être accepté. Les hommages Premium déjà obtenus, les ventes passées et les commissions acquises ne sont jamais touchés. Une suspension se lève en réactivant le code ; une fin de partenariat est définitive.</p>
            <label className={styles.field}>Motif<input name="reason" maxLength={300} autoComplete="off" required /></label>
          </PartnerForm>
        </section>
      ) : null}
    </div>
  );
}

export function PartnerSettingsView({ settings, actions }: { settings: PartnerSettings; actions: PartnerActions }) {
  const percent = (value: number) => String(value / 100).replace(".", ",");
  return (
    <div className={styles.flow}>
      <div className={styles.toolbar}><Link href="/admin/partenaires">Tous les partenaires</Link></div>
      <PartnerForm className={styles.card} action={actions.saveSettingsAction} buttons={[{ label: "Enregistrer les réglages" }]}>
        <h2>Règles du programme</h2>
        <div className={styles.grid}>
          <label className={styles.field}>Remise proposée par défaut (%)<input name="discount" inputMode="decimal" defaultValue={percent(settings.default_discount_basis_points)} required /></label>
          <label className={styles.field}>Commission proposée par défaut (%)<input name="commission" inputMode="decimal" defaultValue={percent(settings.default_commission_basis_points)} required /></label>
          <label className={styles.field}>Validation automatique après (jours)<input name="validation_delay_days" inputMode="numeric" defaultValue={settings.validation_delay_days ?? ""} /></label>
          <label className={styles.field}>Durée d’un code retenu sur un hommage (jours)<input name="referral_days" inputMode="numeric" defaultValue={settings.referral_days} required /></label>
        </div>
        <p className={styles.muted}>Laissez la validation automatique vide pour valider vous-même chaque commission. Remise maximale autorisée par la politique commerciale : {rate(settings.max_discount_basis_points)}.</p>
      </PartnerForm>
      <PartnerForm className={styles.card} action={actions.declareVatAction} buttons={[{ label: "Déclarer ce régime" }]}>
        <h2>Régime de TVA</h2>
        <p>La commission porte sur le montant hors taxe. Quand Stripe relève une TVA sur le paiement, c’est elle qui sert. Sinon, HERITAGE applique le taux déclaré ici : 0 en franchise en base, 20 au taux normal. Vérifiez votre situation avec votre comptable.</p>
        {settings.vat_regimes.length === 0 ? <p><b>Aucun régime déclaré.</b></p> : (
          <ul className={styles.list}>{settings.vat_regimes.map((regime) => <li key={regime.effective_from}><b>{rate(regime.rate_basis_points)}</b> depuis le {instant(regime.effective_from)}{regime.note ? ` : ${regime.note}` : ""}</li>)}</ul>
        )}
        <div className={styles.grid}>
          <label className={styles.field}>Taux applicable (%)<input name="rate" inputMode="decimal" required /></label>
          <label className={styles.field}>Précision (facultatif)<input name="note" maxLength={300} autoComplete="off" /></label>
        </div>
      </PartnerForm>
    </div>
  );
}
