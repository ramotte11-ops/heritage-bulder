import type { ReactNode } from "react";
import Link from "next/link";
import { CopyButton } from "@/components/partners/CopyButton";
import { day, instant, money, PARTNER_STATUS, rate } from "@/lib/partners/display";
import { partnerPath } from "@/lib/partners/offer";
import type { PartnerRecord, PartnerSettings, PartnerSheet, PartnersOverview, PartnerTotals } from "@/lib/partners/types";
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
const vatBase = (basisPoints: number | undefined) => (basisPoints === 0 ? "du montant encaissé" : "du montant encaissé hors TVA");
const complete = (partner: PartnerRecord) => Boolean(partner.legal_name && partner.business_id && partner.billing_address);
/** Solde positif arrivé au seuil ; en fin de partenariat, tout solde positif. */
const owed = (status: PartnerRecord["status"], balance: number, threshold: number) => balance > 0 && (status === "closed" || balance >= threshold);

/** Reprise après restauration : rien ne se verse avant le rapprochement avec le relevé bancaire. */
function OpenPayouts({ actions }: { actions: PartnerActions }) {
  return (
    <section aria-labelledby="ouvrir" className={`${styles.message} ${styles.roomy}`} data-tone="alert">
      <h2 id="ouvrir">Versements suspendus</h2>
      <p>C’est normal avant le tout premier versement, puis après chaque restauration de la base : un virement déjà parti pourrait manquer ici, et être payé deux fois.</p>
      <ol className={styles.steps}>
        <li>Ouvrez le relevé bancaire et relevez les virements faits aux partenaires.</li>
        <li>Comparez-les aux versements de chaque fiche. S’il en manque un, utilisez « Ressaisir un ancien virement » sur la fiche.</li>
        <li>Confirmez ci-dessous. HERITAGE relit alors toutes les ventes, puis ouvre les versements.</li>
      </ol>
      <PartnerForm action={actions.openPayoutsAction} buttons={[{ label: "Confirmer et ouvrir les versements" }]}>
        <label className={styles.check}><input type="checkbox" name="checked" value="yes" required /><span>Tous les virements de mon relevé bancaire figurent dans HERITAGE.</span></label>
        <label className={styles.field}>Ce que vous avez comparé<input name="evidence" maxLength={300} placeholder="Relevé bancaire de décembre 2026" autoComplete="off" required /></label>
      </PartnerForm>
    </section>
  );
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
  const threshold = settings.payout_threshold_cents;
  const due = partners.filter(({ status, totals: { balance_cents } }) => owed(status, balance_cents, threshold));
  const carried = partners.filter((partner) => partner.totals.balance_cents > 0 && !due.includes(partner));
  const debts = partners.filter(({ totals: { balance_cents } }) => balance_cents < 0);
  const sum = (list: typeof partners) => list.reduce((amount, partner) => amount + partner.totals.balance_cents, 0);
  return (
    <div className={styles.flow}>
      {settings.vat_regimes.length === 0 ? (
        <div className={styles.message} data-tone="alert">
          <p><b>Activation des partenaires verrouillée : confirmation fiscale à enregistrer.</b></p>
          <p>La configuration « {settings.planned_vat_basis_points === 0 ? "franchise en base de TVA" : `TVA à ${rate(settings.planned_vat_basis_points)}`} » est préparée, mais pas encore confirmée. <Link href="/admin/partenaires/reglages" prefetch={false}>Ouvrir les réglages</Link></p>
        </div>
      ) : null}
      {late > 0 || codes > 0 ? (
        <div className={styles.message} data-tone="alert">
          {late > 0 ? <p>{plural(late, "vente attend", "ventes attendent")} la mise à jour de {late > 1 ? "leur" : "sa"} commission.</p> : null}
          {codes > 0 ? <p>{plural(codes, "ancien code reste", "anciens codes restent")} à fermer chez Stripe. HERITAGE les refuse déjà.</p> : null}
        </div>
      ) : null}
      <div className={styles.toolbar}>
        <Link className={styles.button} href="/admin/partenaires/nouveau" prefetch={false}>Nouveau partenaire</Link>
        <Link href="/admin/partenaires/reglages" prefetch={false}>Réglages du programme</Link>
      </div>
      {!settings.payouts_open && (totals.sales > 0 || totals.paid_cents > 0) ? <OpenPayouts actions={actions} /> : null}
      <section aria-labelledby="remunerer" className={styles.stack}>
        <h2 id="remunerer">À rémunérer</h2>
        {due.length === 0 ? <p className={styles.muted}>Aucun partenaire n’a de versement à recevoir ce mois-ci. Le seuil est de {money(threshold)}.</p> : (
          <>
            <ul className={styles.list}>
              {due.map((partner) => (
                <li key={partner.id} className={styles.line}>
                  <b>{money(partner.totals.balance_cents)}</b>
                  <Link href={`/admin/partenaires/${partner.id}#versement`} prefetch={false}>{partner.display_name}</Link>
                  <span className={styles.muted}>{partner.status === "closed" ? "règlement final" : `seuil de ${money(threshold)} atteint`}, {partner.last_paid_on ? `dernier virement le ${day(partner.last_paid_on)}` : "aucun virement à ce jour"}</span>
                </li>
              ))}
            </ul>
            <p><b>{money(sum(due))}</b> à virer, une fois par mois, depuis votre banque.</p>
          </>
        )}
        {carried.length > 0 ? <p className={styles.muted}>Reportés au mois suivant, sous le seuil : {carried.map((partner) => `${partner.display_name} (${money(partner.totals.balance_cents)})`).join(", ")}.</p> : null}
        {debts.length > 0 ? <p className={styles.muted}>Soldes négatifs, à déduire ou à récupérer : {debts.map((partner) => `${partner.display_name} (${money(partner.totals.balance_cents)}${partner.status === "closed" ? ", partenariat terminé" : ""})`).join(", ")}.</p> : null}
      </section>
      <section aria-labelledby="synthese" className={styles.stack}>
        <h2 id="synthese">Synthèse</h2>
        <Figures rows={[
          ["Partenaires actifs", totals.active_partners],
          ["Ventes attribuées", totals.sales - totals.cancelled_sales],
          ["Encaissé, net des remboursements", money(totals.revenue_cents)],
          ["Remises accordées", money(totals.discount_cents)],
          ...money4(totals).slice(0, 3),
          ["Soldes positifs", money(sum(due) + sum(carried))],
        ]} />
      </section>
      <section aria-labelledby="liste" className={styles.stack}>
        <h2 id="liste">Partenaires</h2>
        {partners.length === 0 ? <p className={styles.muted}>Aucun partenaire pour le moment.</p> : (
          <table className={styles.table} role="table">
            <thead role="rowgroup"><tr role="row">{["Partenaire", "Statut", "Code", "Ventes", "En attente", "Versé", "Solde", "Espace"].map((title) => <th key={title} role="columnheader" scope="col">{title}</th>)}</tr></thead>
            <tbody role="rowgroup">
              {partners.map((partner) => (
                <tr role="row" key={partner.id}>
                  <td role="cell"><Link href={`/admin/partenaires/${partner.id}`} prefetch={false}>{partner.display_name}</Link></td>
                  <td role="cell" data-label="Statut"><span>{badge(partner.status)}{partner.business_verified || partner.status === "closed" ? null : <small>identité à vérifier</small>}</span></td>
                  <td role="cell" data-label="Code"><span className={styles.codeText}>{partner.code}</span></td>
                  <td role="cell" data-label="Ventes">{partner.totals.sales - partner.totals.cancelled_sales}</td>
                  <td role="cell" data-label="En attente">{money(partner.totals.pending_cents)}</td>
                  <td role="cell" data-label="Versé">{money(partner.totals.paid_cents)}</td>
                  <td role="cell" data-label="Solde"><b>{money(partner.totals.balance_cents)}</b></td>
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
  const { partner, terms, totals, payable, unsettled, settlements, sales, payouts, invitation } = sheet;
  const partnerId = partner.id;
  const active = terms.find(({ state }) => state === "active") ?? null;
  const changed = active !== null && (active.code !== partner.code || active.discount_basis_points !== partner.discount_basis_points || active.commission_basis_points !== partner.commission_basis_points);
  const closed = partner.status === "closed";
  const link = active ? `${site}${partnerPath(active.code)}` : null;
  const pages = Math.max(1, Math.ceil(totals.sales / pageSize));
  const vat = settings.vat_regimes[0];
  const verified = partner.business_verified_at !== null;
  const last = payouts.find(({ cancelled_at }) => cancelled_at === null) ?? null;
  const siret = partner.established_in_france ? partner.business_id : null;
  return (
    <div className={styles.flow}>
      <div className={styles.toolbar}>
        <Link href="/admin/partenaires" prefetch={false}>Tous les partenaires</Link>
        {badge(partner.status)}
        <span className={styles.muted}>{partner.has_access ? "Espace partenaire ouvert" : invitation && !invitation.expired ? `Invitation valable jusqu’au ${instant(invitation.expires_at)}` : "Espace partenaire non ouvert"}</span>
      </div>

      <section className={styles.stack} aria-labelledby="chiffres">
        <h2 id="chiffres">Résultats</h2>
        <Figures rows={[["Ventes attribuées", totals.sales - totals.cancelled_sales], ["Encaissé, net des remboursements", money(totals.revenue_cents)], ["Remises accordées", money(totals.discount_cents)], ...money4(totals)]} />
      </section>

      <section className={styles.card} aria-labelledby="conditions">
        <h2 id="conditions">Code, lien et conditions</h2>
        {active && link ? (
          <dl className={styles.pairs}>
            <div><dt>Code</dt><dd><b className={styles.codeText}>{active.code}</b> <CopyButton className={styles.copy} value={active.code} label="Copier le code" /></dd></div>
            <div><dt>Lien</dt><dd><span>{link.replace(/^https?:\/\//, "")}</span> <CopyButton className={styles.copy} value={link} label="Copier le lien" /></dd></div>
            <div><dt>Remise</dt><dd>{rate(active.discount_basis_points)}</dd></div>
            <div><dt>Commission</dt><dd>{rate(active.commission_basis_points)} {vatBase(vat?.rate_basis_points)}</dd></div>
          </dl>
        ) : <p>{closed ? "Le code n’est plus actif." : `Le code ${partner.code} n’est pas actif : aucune vente ne peut l’utiliser.`}</p>}
        {!closed && (active === null || changed) ? (
          <PartnerForm action={actions.activatePartnerAction} hidden={{ partnerId }} buttons={[{ label: active ? "Appliquer les nouvelles conditions" : "Activer ce code", disabled: !verified || !vat }]}>
            {verified && vat ? null : (
              <div className={styles.message} data-tone="alert"><p><b>Avant l’activation, il reste :</b></p><ul>
                {verified ? null : <li><a href="#identite">à vérifier l’identité professionnelle du partenaire</a></li>}
                {vat ? null : <li><Link href="/admin/partenaires/reglages" prefetch={false}>à enregistrer la confirmation fiscale de HERITAGE</Link></li>}
              </ul></div>
            )}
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

      {closed ? null : (
        <section className={styles.card} aria-labelledby="identite">
          <h2 id="identite">Identité professionnelle</h2>
          {verified ? <p>Vérifiée le {instant(partner.business_verified_at!)} : {partner.business_evidence}. Changer le nom, le numéro ou le pays d’établissement demandera une nouvelle vérification.</p>
            : !complete(partner) ? <p>À compléter dans <a href="#fiche">la fiche</a> : nom ou raison sociale, {partner.established_in_france ? "SIRET" : "numéro d’entreprise"} et adresse de facturation.</p> : (
              <PartnerForm action={actions.verifyBusinessAction} hidden={{ partnerId }} buttons={[{ label: "Confirmer la vérification" }]}>
                <p>{active ? "L’identité a changé depuis la dernière vérification. Le code continue de fonctionner, mais contrôlez-la dès que possible." : "Contrôlez vous-même que l’activité existe et correspond à cette personne."}</p>
                <p><b>{partner.legal_name}</b>, {partner.business_id}</p>
                {siret ? <p><a href={`https://annuaire-entreprises.data.gouv.fr/etablissement/${siret}`} target="_blank" rel="noopener noreferrer">Ouvrir l’Annuaire des Entreprises, service public gratuit</a> (nouvel onglet)</p> : null}
                <label className={styles.check}><input type="checkbox" name="checked" value="yes" required /><span>L’activité est déclarée, en cours, et au nom de ce partenaire.</span></label>
                <label className={styles.field}>Ce que vous avez consulté<input name="evidence" maxLength={300} defaultValue={siret ? "Annuaire des Entreprises" : ""} autoComplete="off" required /></label>
              </PartnerForm>
            )}
        </section>
      )}

      <section className={styles.stack} aria-labelledby="ventes">
        <h2 id="ventes">Ventes et commissions</h2>
        {sales.length === 0 ? <p className={styles.muted}>Aucune vente attribuée pour le moment.</p> : (
          <>
            <p className={styles.muted}>{settings.validation_delay_days === null ? "Vous validez chaque commission avant de la verser." : `Une commission est validée d’elle-même ${settings.validation_delay_days} jours après l’encaissement, sauf remboursement en cours, contestation ou anomalie. Valider n’est jamais verser. Ne cochez une vente que pour faire exception.`}</p>
            <SalesDecisions partnerId={partnerId} sales={sales} action={actions.decideSalesAction} />
            {pages > 1 ? <nav className={styles.pagination} aria-label="Pages des ventes">
              {page > 1 ? <Link href={`?page=${page - 1}#ventes`} prefetch={false}>Plus récentes</Link> : <span />}<span>Page {page} sur {pages}</span>{page < pages ? <Link href={`?page=${page + 1}#ventes`} prefetch={false}>Plus anciennes</Link> : <span />}
            </nav> : null}
          </>
        )}
      </section>

      <section className={styles.card} aria-labelledby="versement">
        <h2 id="versement">Enregistrer un versement</h2>
        {!settings.payouts_open ? <p>Les versements sont suspendus jusqu’au rapprochement avec votre relevé bancaire. <Link href="/admin/partenaires#ouvrir" prefetch={false}>Voir la marche à suivre</Link></p>
          : totals.balance_cents <= 0 ? <p className={styles.muted}>{totals.balance_cents < 0 ? "Rien à verser : le solde est négatif." : "Rien à verser : aucune commission validée n’attend son règlement."}</p>
            : <PayoutForm partnerId={partnerId} payable={payable} threshold={closed ? 0 : settings.payout_threshold_cents} last={last} today={today} action={actions.recordPayoutAction} />}
        {unsettled.length > 0 ? (
          <details className={styles.more} open={!settings.payouts_open}><summary>Ressaisir un ancien virement, après une restauration</summary>
            <PayoutForm recovered partnerId={partnerId} payable={unsettled} threshold={0} last={last} today={today} action={actions.recordPayoutAction} />
          </details>
        ) : null}
      </section>

      {totals.balance_cents < 0 ? (
        <section className={styles.card} aria-labelledby="dette">
          <h2 id="dette">Solde négatif : {money(-totals.balance_cents)}</h2>
          <PartnerForm action={actions.settleDebtAction} hidden={{ partnerId, amount: (-totals.balance_cents / 100).toFixed(2) }} buttons={[
            { label: "Enregistrer une somme rendue", field: ["kind", "repayment"], tone: "secondary" },
            { label: "Renoncer à cette somme", field: ["kind", "waiver"], tone: "danger" },
          ]}>
            <p>{closed ? "Le partenariat est terminé : cette somme reste due par le partenaire, sans aucun prélèvement automatique." : "Cette somme sera déduite des prochaines commissions. Vous n’avez rien à faire."} Les deux actions ci-dessous sont exceptionnelles ; elles s’ajoutent à l’historique, sans rien effacer.</p>
            <label className={styles.field}>Motif, ou référence du virement reçu<input name="reason" maxLength={300} autoComplete="off" required /></label>
          </PartnerForm>
        </section>
      ) : null}

      <section className={styles.stack} aria-labelledby="versements">
        <h2 id="versements">Versements enregistrés</h2>
        {payouts.length === 0 ? <p className={styles.muted}>Aucun versement enregistré.</p> : (
          <ul className={styles.list}>
            {payouts.map((payout) => (
              <li key={payout.id}>
                <div className={styles.line}><b>{money(payout.amount_cents)}</b><span>{day(payout.paid_on)}, {payout.reference}, {plural(payout.sales, "vente", "ventes")}</span>{payout.cancelled_at ? <span className={styles.badge} data-sale="cancelled">Annulé</span> : null}{payout.recovered ? <span className={styles.badge}>Ressaisi</span> : null}</div>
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
        {settlements.length > 0 ? (
          <ul className={styles.list} aria-label="Soldes négatifs réglés">
            {settlements.map((item) => <li key={item.recorded_at}><div className={styles.line}><b>{money(item.amount_cents)}</b><span>{item.kind === "waiver" ? "Renonciation" : "Rendu par le partenaire"}, {instant(item.recorded_at)}</span></div><p className={styles.muted}>{item.reason}</p></li>)}
          </ul>
        ) : null}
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
      <div className={styles.toolbar}><Link href="/admin/partenaires" prefetch={false}>Tous les partenaires</Link></div>
      <PartnerForm className={styles.card} action={actions.saveSettingsAction} buttons={[{ label: "Enregistrer les réglages" }]}>
        <h2>Règles du programme</h2>
        <div className={styles.grid}>
          <label className={styles.field}>Remise proposée par défaut (%)<input name="discount" inputMode="decimal" defaultValue={percent(settings.default_discount_basis_points)} required /></label>
          <label className={styles.field}>Commission proposée par défaut (%)<input name="commission" inputMode="decimal" defaultValue={percent(settings.default_commission_basis_points)} required /></label>
          <label className={styles.field}>Validation automatique, en jours après l’encaissement<input name="validation_delay_days" inputMode="numeric" defaultValue={settings.validation_delay_days ?? ""} /></label>
          <label className={styles.field}>Versement à partir de (€)<input name="payout_threshold" inputMode="decimal" defaultValue={(settings.payout_threshold_cents / 100).toFixed(2).replace(".", ",")} required /></label>
          <label className={styles.field}>Durée de conservation d’un code (jours)<input name="referral_days" inputMode="numeric" defaultValue={settings.referral_days} required /></label>
        </div>
        <p className={styles.muted}>Un nouveau délai ne concerne que les ventes suivantes. Laissez-le vide pour valider vous-même chaque commission. Le code est conservé sur le lien suivi et sur l’hommage, pas au-delà ; un code arrêté n’ouvre plus aucune remise, même conservé. Remise maximale autorisée par la politique commerciale : {rate(settings.max_discount_basis_points)}.</p>
      </PartnerForm>
      <PartnerForm className={styles.card} action={actions.confirmVatAction} buttons={[{ label: "Enregistrer cette confirmation" }]}>
        <h2>Régime de TVA de HERITAGE</h2>
        {settings.vat_regimes.length === 0 ? (
          <p><b>Régime envisagé : {settings.planned_vat_basis_points === 0 ? "franchise en base, TVA non applicable" : `TVA à ${rate(settings.planned_vat_basis_points)}`}. Il n’est pas confirmé.</b> Tant qu’aucune confirmation fiscale n’est enregistrée ici, aucun partenaire ne peut être activé.</p>
        ) : (
          <ul className={styles.list}>{settings.vat_regimes.map((regime) => <li key={regime.effective_from}><b>{regime.rate_basis_points === 0 ? "Franchise en base" : `TVA à ${rate(regime.rate_basis_points)}`}</b>, appliquée depuis le {instant(regime.effective_from)}<p className={styles.muted}>Confirmée le {day(regime.confirmed_on)} : {regime.evidence}</p></li>)}</ul>
        )}
        <p>Franchise en base : la commission porte sur le montant encaissé. Avec TVA : elle porte sur le montant encaissé hors TVA. Un changement de régime ne concerne que les ventes suivantes ; les commissions passées ne sont jamais recalculées. Si Stripe relève une TVA sur un paiement, c’est elle qui compte.</p>
        <div className={styles.grid}>
          <label className={styles.field}>Taux de TVA (%), 0 en franchise<input name="rate" inputMode="decimal" defaultValue={settings.vat_regimes.length === 0 ? percent(settings.planned_vat_basis_points) : ""} required /></label>
          <label className={styles.field}>Date de la confirmation<input name="confirmedOn" type="date" required /></label>
          <label className={`${styles.field} ${styles.wide}`}>Confirmée par, et sur quel document<input name="evidence" maxLength={300} placeholder="Expert-comptable, courrier du…" autoComplete="off" required /></label>
        </div>
      </PartnerForm>
    </div>
  );
}
