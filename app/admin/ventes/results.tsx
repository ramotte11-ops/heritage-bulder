import type { AdminJson } from "@/lib/commerce/admin/admin-reads";
import { Facts, Notice, ReadNotice, SalesTable, SALES_ROOT } from "./components";
import { count, currencyCode, date, label, money, record, reference, rows, text, uuid } from "./display";
import {
  financialState, grantState, incidentState, incidentType, objectState, paymentRole, paymentState,
  reconciliationState, recommendedAction,
} from "./labels";
import styles from "./page.module.css";

function orderLink(id: unknown, ref: unknown) {
  const name = reference(ref);
  const key = uuid(id);
  return key && name ? <a href={SALES_ROOT + "/commandes/" + key}>{name}</a> : name ?? "Indisponible";
}

function incidentFlag(value: unknown) {
  return typeof value === "boolean" ? (value ? "Ouvert" : "Aucun ouvert") : "Indisponible";
}

export function Overview({ data }: { data: AdminJson }) {
  const currencies = rows(data.money);
  if (!currencies || data.environment !== process.env.HERITAGE_COMMERCE_ENVIRONMENT) return <ReadNotice status="unavailable" />;
  const orders = record(data.orders);
  const incidents = record(data.incidents);
  return (
    <>
      <section className={styles.notice}>
        <h2>Vue d’ensemble</h2>
        <p>Les faits sont comptés à leur inscription dans la base. Pour un paiement, cette date peut différer de la date indiquée par Stripe.</p>
        <Facts items={[
          ["Commandes enregistrées", count(orders.created)],
          ["Paiements en traitement", count(orders.processing)],
          ["Incidents ouverts sur la période", count(incidents.open)],
          ["Incidents ouverts toutes périodes", count(data.open_incidents_all_periods)],
        ]} />
      </section>
      {currencies.length === 0 ? (
        <Notice title="Aucun mouvement financier">Aucun encaissement, remboursement ou montant contesté n’a été inscrit pour cette période.</Notice>
      ) : currencies.map((row, index) => {
        const code = currencyCode(row.currency);
        return (
          <section key={code ?? index} className={styles.notice}>
            <h2>{code ? `Flux en ${code}` : "Devise indisponible"}</h2>
            <Facts items={[
              ["Paiements confirmés", count(row.payments_confirmed)],
              ["Encaissé brut", money(row.collected_gross_cents, code)],
              ["Remboursements acquis", money(record(row.refunds_succeeded).amount_cents, code)],
              ["Remboursements en attente", money(record(row.refunds_pending).amount_cents, code)],
              ["Montants contestés", money(record(row.disputes_open).amount_cents, code)],
              ["Contestations perdues", money(record(row.disputes_lost).amount_cents, code)],
            ]} />
          </section>
        );
      })}
      <p className={styles.note}>L’encaissé brut inclut les paiements surnuméraires ou sans commande. Il est présenté avant remboursements, contestations et frais.</p>
    </>
  );
}

export function Orders({ items }: { items: AdminJson[] }) {
  return <SalesTable title="Commandes de la période" headings={["Commande", "Prix historique", "Paiement", "Activation Premium", "État financier", "Incident"]}
    lines={items.map((item) => [
      <>{orderLink(item.order_id, item.admin_ref)}<small>{date(item.created_at)}</small></>,
      <>{money(item.unit_amount_cents, item.currency)}{item.tax_behavior === "inclusive" && " TTC"}
        {item.amount_total_cents != null && <small>Total de la session · {money(item.amount_total_cents, item.currency)}</small>}</>,
      label(item.payment_state, paymentState), label(item.grant_state, grantState),
      label(item.financial_state, financialState),
      item.has_open_incident === false && item.has_incident === true ? "Incident clos" : incidentFlag(item.has_open_incident),
    ])} />;
}

export function Payments({ items, detail = false }: { items: AdminJson[]; detail?: boolean }) {
  const lines = items.map((item) => {
    const refunds = <>
      {money(item.amount_refunded_cents, item.currency)} <small>En attente · {money(item.amount_refund_pending_cents, item.currency)}</small>
    </>;
    const common = [
      <>{reference(item.admin_ref) ?? "Indisponible"}<small>Inscrit le {date(item.recorded_at)}</small>
        {item.provider_paid_at != null && <small>Payé le {date(item.provider_paid_at)}</small>}</>,
      money(item.amount_cents, item.currency),
      <>{label(item.role, paymentRole)}{!detail && <small>{label(item.reconciliation_state, reconciliationState)}</small>}</>,
      <>{label(item.financial_state, financialState)}
        {item.dispute_status != null && <small>Contestation · {label(item.dispute_status, objectState)}</small>}</>,
      refunds,
    ];
    return detail ? common : [...common, item.order_id === null ? "Aucune" : orderLink(item.order_id, item.order_admin_ref)];
  });
  const headings = ["Paiement", "Montant", "Type", "État financier", "Remboursements acquis"];
  return <SalesTable title={detail ? "Encaissements rattachés" : "Encaissements de la période"}
    headings={detail ? headings : [...headings, "Commande"]} lines={lines} />;
}

const amountSources = {
  payment: "Encaissement visé", order_total: "Total payé de la commande", order_price: "Prix historique de la commande",
};

export function Incidents({ items, detail = false }: { items: AdminJson[]; detail?: boolean }) {
  return <SalesTable title={detail ? "Incidents rattachés" : "Incidents de la période"} headings={[
    "Incident", "Nature", "Priorité et état", ...(detail ? [] : ["Commande", "Montant"]), "Suite recommandée",
  ]} lines={items.map((item) => [
    <>{reference(item.admin_ref) ?? "Indisponible"}<small>{date(item.created_at)}</small></>,
    <>{label(item.incident_type, incidentType)}{item.blocks_new_checkout === true && <small>Bloque un nouvel achat</small>}</>,
    <>{label(item.priority, { P1: "P1", P2: "P2", P3: "P3" })}<small>{label(item.state, incidentState)}</small></>,
    ...(detail ? [] : [
      item.order_id === null ? "Aucune" : orderLink(item.order_id, item.order_admin_ref),
      <>{money(item.amount_cents, item.currency)}{item.amount_source != null && <small>{label(item.amount_source, amountSources)}</small>}</>,
    ]),
    label(item.recommended_action, recommendedAction),
  ])} />;
}

function FinancialObjects({ items }: { items: AdminJson[] }) {
  const objects = items.flatMap((item) =>
    (rows(item.financial_objects) ?? []).map((object) => ({ object, payment: reference(item.admin_ref) })),
  );
  return objects.length > 0 && <SalesTable title="Remboursements et contestations rattachés"
    headings={["Paiement", "Nature", "État", "Montant", "Date de première inscription"]}
    lines={objects.map(({ object, payment }) => [
      payment ?? "Indisponible", label(object.kind, { refund: "Remboursement", dispute: "Contestation" }),
      label(object.status, objectState), money(object.amount_cents, object.currency), date(object.first_observed_at),
    ])} />;
}

export function OrderSheet({ data }: { data: AdminJson }) {
  const order = record(data.order);
  const name = reference(order.admin_ref);
  const payments = rows(data.payments);
  const incidents = rows(data.incidents);
  if (!name || !payments || !incidents) return <ReadNotice status="unavailable" />;
  const price = record(order.price);
  const amounts = record(order.amounts);
  const memorial = record(data.memorial);
  const transitions = record(data.transitions);
  const ledger = record(data.ledger);
  const transitionItems = rows(transitions.items);
  const ledgerItems = rows(ledger.items);
  if (!transitionItems || !ledgerItems) return <ReadNotice status="unavailable" />;

  return (
    <>
      <section className={styles.notice}>
        <h2>{name}</h2>
        <Facts items={[
          ["Enregistrée le (heure de Paris)", date(order.created_at)],
          ["Paiement", label(order.payment_state, paymentState)],
          ["Activation Premium", label(order.grant_state, grantState)],
          ["État financier", label(order.financial_state, financialState)],
          ["Prix historique", money(price.unit_amount_cents, price.currency) + (price.tax_behavior === "inclusive" ? " TTC" : "")],
          ["Total de la session", money(amounts.total_cents, price.currency)],
          ["Encaissé brut de la commande", money(amounts.collected_cents, price.currency)],
          ["Remboursements acquis", money(amounts.refunded_cents, price.currency)],
          ["Remboursements en attente", money(amounts.refund_pending_cents, price.currency)],
          ["Hommage", memorial.deleted === true ? "Définitivement supprimé" : label(memorial.status, {
            draft: "Brouillon", published: "Publié", withdrawn: "Retiré", archived: "Archivé", ready: "Prêt",
          })],
        ]} />
        {memorial.deleted === true && <p>Les traces financières restent consultables après la suppression définitive de l’hommage.</p>}
      </section>
      {payments.length ? <Payments items={payments} detail /> : <Notice title="Aucun encaissement">Aucun paiement confirmé n’est rattaché à cette commande.</Notice>}
      <FinancialObjects items={payments} />
      {incidents.length > 0 && <Incidents items={incidents} detail />}
      {transitionItems.length > 0 && (
        <SalesTable title={`Historique des états · ${transitionItems.length} affichés sur ${count(transitions.total)}`}
          headings={["Date (heure de Paris)", "Axe", "État précédent", "Nouvel état"]}
          lines={transitionItems.map((item) => {
            const labels = item.axis === "grant" ? grantState : item.axis === "financial" ? financialState : paymentState;
            return [date(item.at), label(item.axis, { grant: "Activation Premium", payment: "Paiement", financial: "Financier" }),
              item.from === null ? "Initial" : label(item.from, labels), label(item.to, labels)];
          })} />
      )}
      {ledgerItems.length > 0 && (
        <SalesTable title={`Journal financier · ${ledgerItems.length} affichés sur ${count(ledger.total)}`}
          headings={["Date (heure de Paris)", "Écriture", "État", "Montant"]}
          lines={ledgerItems.map((item) => [
            date(item.at), label(item.type, {
              payment: "Encaissement", refund: "Remboursement", dispute: "Contestation",
              dispute_funds_withdrawn: "Fonds retirés", dispute_funds_reinstated: "Fonds restitués", adjustment: "Ajustement",
            }),
            label(item.status, objectState), money(item.amount_cents, item.currency),
          ])} />
      )}
    </>
  );
}

export function PriceHistory({ data }: { data: AdminJson }) {
  const items = rows(data.snapshots);
  if (!items) return <ReadNotice status="unavailable" />;
  if (!items.length) return <Notice title="Aucun tarif historique">Aucun instantané tarifaire n’a été enregistré sur une commande.</Notice>;
  return <SalesTable title="Instantanés tarifaires · 10 plus récents au maximum"
    headings={["Prix à la commande", "Première commande", "Dernière commande", "Commandes", "Avec paiement confirmé"]}
    lines={items.map((item) => [
      money(item.unit_amount_cents, item.currency) + (item.tax_behavior === "inclusive" ? " TTC" : ""),
      date(item.first_order_at), date(item.last_order_at), count(item.orders), count(item.paid_orders),
    ])} />;
}

export function nextCursor(value: unknown, payments: boolean) {
  const cursor = record(value);
  const after = text(payments ? cursor.after_recorded_at : cursor.after_created_at);
  const id = uuid(cursor.after_id);
  return after && Number.isFinite(Date.parse(after)) && id ? { after, id } : undefined;
}
