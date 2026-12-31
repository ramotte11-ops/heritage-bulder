import type { PartnerSpace } from "@/lib/partners/types";
import { day, money, rate, SALE_STATUS } from "@/lib/partners/display";
import { CopyButton } from "./CopyButton";
import styles from "./partner-space.module.css";

/**
 * INFLUENCE-01 — le tableau de bord d'un partenaire. Trois questions, dans
 * l'ordre : que dois-je partager, combien m'est dû, d'où vient ce montant.
 * Lecture seule ; aucune donnée d'une famille n'arrive jusqu'ici.
 */
export function PartnerDashboard({ space, link, page, pageSize }: { space: PartnerSpace; link: string | null; page: number; pageSize: number }) {
  const { partner, terms, totals, sales, payouts } = space;
  const counted = totals.sales - totals.cancelled_sales;
  const pages = Math.max(1, Math.ceil(totals.sales / pageSize));
  return (
    <>
      <div className={styles.intro}>
        <h1>Bonjour {partner.display_name}</h1>
        <nav className={styles.nav} aria-label="Dans cet espace">
          <a href="#partager">Partager</a><a href="#ventes">Ventes</a><a href="#versements">Versements</a>
        </nav>
      </div>

      <section id="partager" className={styles.share} aria-labelledby="titre-partager">
        <h2 id="titre-partager">À partager</h2>
        {terms && link ? (
          <>
            <div className={styles.shareRow}>
              <div><p className={styles.label}>Votre code</p><p className={styles.code} data-partner-code="">{terms.code}</p></div>
              <CopyButton value={terms.code} label="Copier votre code" className={styles.copy} />
            </div>
            <div className={styles.shareRow}>
              <div><p className={styles.label}>Votre lien</p><p className={styles.link}>{link.replace(/^https?:\/\//, "")}</p></div>
              <CopyButton value={link} label="Copier votre lien" className={styles.copy} />
            </div>
            <dl className={styles.terms}>
              <div><dt>Votre communauté</dt><dd><b>{rate(terms.discount_basis_points)}</b> de remise sur l’Hommage Premium</dd></div>
              <div><dt>Votre commission</dt><dd><b>{rate(terms.commission_basis_points)}</b> du montant hors taxe encaissé</dd></div>
            </dl>
            <p className={styles.note}>Signalez toujours clairement votre partenariat rémunéré avec HERITAGE lorsque vous partagez ce code ou ce lien.</p>
          </>
        ) : (
          <p className={styles.notice} role="status">
            {partner.status === "closed" ? "Votre partenariat est terminé. Votre code n’est plus actif ; votre historique reste consultable ici."
              : partner.status === "suspended" ? "Votre partenariat est suspendu. Votre code n’est pas utilisable pour le moment ; vos commissions déjà acquises restent visibles."
                : "Votre code est en cours de préparation. Il apparaîtra ici dès son activation."}
          </p>
        )}
      </section>

      <section className={styles.balance} aria-labelledby="titre-solde">
        <div className={styles.due}>
          <h2 id="titre-solde">Solde à recevoir</h2>
          <p className={styles.amount} data-balance={totals.balance_cents}>{money(Math.max(0, totals.balance_cents))}</p>
          {totals.deduction_cents > 0 ? (
            <p className={styles.note}>
              {totals.balance_cents < 0
                ? `${money(-totals.balance_cents)} seront déduits de votre prochain versement, à la suite d’une vente remboursée ou contestée.`
                : `Après déduction de ${money(totals.deduction_cents)}, à la suite d’une vente remboursée ou contestée.`}
            </p>
          ) : null}
        </div>
        <dl className={styles.figures}>
          <div><dt>Ventes attribuées</dt><dd>{counted}</dd></div>
          <div><dt>Commissions en attente</dt><dd>{money(totals.pending_cents)}</dd></div>
          <div><dt>Commissions validées</dt><dd>{money(totals.validated_cents)}</dd></div>
          <div><dt>Déjà versées</dt><dd>{money(totals.paid_cents)}</dd></div>
        </dl>
      </section>

      <section id="ventes" aria-labelledby="titre-ventes" className={styles.block}>
        <h2 id="titre-ventes">Vos ventes</h2>
        {sales.length === 0 ? <p className={styles.notice}>Aucune vente pour le moment. Elles apparaîtront ici dès le paiement confirmé.</p> : (
          <div className={styles.table}>
            <table role="table">
              <caption>Montants hors taxe réellement encaissés, remise déduite.</caption>
              <thead role="rowgroup"><tr role="row">
                {["Date", "Référence", "Montant retenu", "Commission", "Statut"].map((title) => <th key={title} role="columnheader" scope="col">{title}</th>)}
              </tr></thead>
              <tbody role="rowgroup">
                {sales.map((sale) => (
                  <tr role="row" key={sale.reference}>
                    <td role="cell" data-label="Date">{day(sale.sold_on)}</td>
                    <th role="rowheader" scope="row">{sale.reference}</th>
                    <td role="cell" data-label="Montant retenu">{money(sale.eligible_cents)}</td>
                    <td role="cell" data-label="Commission"><span><b>{money(sale.commission_cents)}</b> <small>({rate(sale.commission_basis_points)})</small></span></td>
                    <td role="cell" data-label="Statut">
                      <span className={styles.status} data-status={sale.status}>{SALE_STATUS[sale.status]}</span>
                      {sale.on_hold ? <small>Remboursement ou contestation en cours</small> : null}
                      {sale.regularisations.map((item, index) => (
                        <small key={index}>Régularisation du {day(item.on)} : {item.amount_cents > 0 ? "+" : ""}{money(item.amount_cents)}</small>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 ? (
          <nav className={styles.pages} aria-label="Pages des ventes">
            {page > 1 ? <a href={`?page=${page - 1}#ventes`}>Plus récentes</a> : <span />}
            <span>Page {page} sur {pages}</span>
            {page < pages ? <a href={`?page=${page + 1}#ventes`}>Plus anciennes</a> : <span />}
          </nav>
        ) : null}
      </section>

      <section id="versements" aria-labelledby="titre-versements" className={styles.block}>
        <h2 id="titre-versements">Vos versements</h2>
        {payouts.length === 0 ? <p className={styles.notice}>Aucun versement enregistré pour le moment.</p> : (
          <ul className={styles.payouts}>
            {payouts.map((payout) => (
              <li key={`${payout.paid_on}${payout.reference}${payout.cancelled}`} data-cancelled={payout.cancelled || undefined}>
                <div><b>{money(payout.amount_cents)}</b><small>{payout.cancelled ? "Enregistrement annulé" : "Virement"} du {day(payout.paid_on)}</small></div>
                <span>{payout.reference}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <details className={styles.help}>
        <summary>Comment sont calculées vos commissions&nbsp;?</summary>
        <p>Une commission naît lorsqu’un Hommage Premium est payé avec votre code et activé. Elle est calculée sur le montant hors taxe réellement encaissé, après la remise, au taux en vigueur le jour de la vente.</p>
        <p>Elle reste en attente jusqu’à sa validation par HERITAGE, puis rejoint votre solde. Une vente remboursée ou contestée est régularisée, même après un versement : la différence est déduite du suivant, et reste toujours visible ici.</p>
        <p>Une même vente ne peut être attribuée qu’à un seul partenaire. L’identité des familles et leurs hommages ne vous sont jamais communiqués.</p>
      </details>
    </>
  );
}
