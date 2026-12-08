import { notFound } from "next/navigation";
import { authorizeCommerceAdmin, readCommerce } from "@/lib/admin/commerce-access";
import type {
  AdminJson, AdminReadResult, IncidentListQuery, OrderListQuery, PaymentListQuery,
} from "@/lib/commerce/admin/admin-reads";
import { Notice, QueryForm, ReadNotice, SalesShell, SALES_ROOT, salesPath, type Section } from "./components";
import { money, rows } from "./display";
import { salesHref, salesQuery, type SalesQuery, type SearchParameters, type ListSection } from "./query";
import { Incidents, nextCursor, Orders, OrderSheet, Overview, Payments, PriceHistory } from "./results";
import styles from "./page.module.css";

function readList(section: ListSection, { page, period, values }: SalesQuery) {
  const base = { ...period, ...page, search: values.reference };
  switch (section) {
    case "commandes":
      return readCommerce((reads, ctx) => reads.listOrders(ctx, {
        ...base,
        paymentState: values.paiement as OrderListQuery["paymentState"],
        grantState: values.premium as OrderListQuery["grantState"],
        financialState: values.finance as OrderListQuery["financialState"],
        hasOpenIncident: values.incident === undefined ? undefined : values.incident === "oui",
      }));
    case "paiements":
      return readCommerce((reads, ctx) => reads.listPayments(ctx, {
        ...base,
        role: values.role as PaymentListQuery["role"],
        financialState: values.finance as PaymentListQuery["financialState"],
        currency: values.devise?.toLowerCase(),
        reconciliation: values.rapprochement as PaymentListQuery["reconciliation"],
      }));
    case "incidents":
      return readCommerce((reads, ctx) => reads.listIncidents(ctx, {
        ...base,
        incidentType: values.nature as IncidentListQuery["incidentType"],
        priority: values.priorite as IncidentListQuery["priority"],
        state: values.etat as IncidentListQuery["state"],
      }));
  }
}

function ListResult({ section, query, result }: {
  section: ListSection;
  query: SalesQuery;
  result: AdminReadResult<AdminJson>;
}) {
  if (result.status !== "ok") return <ReadNotice status={result.status} />;
  const items = rows(result.data.items);
  const next = nextCursor(result.data.next_cursor, section === "paiements");
  if (result.data.outcome !== "ok" || !items || (result.data.next_cursor !== null && !next)) {
    return <ReadNotice status="unavailable" />;
  }
  const Component = { commandes: Orders, paiements: Payments, incidents: Incidents }[section];
  const path = salesPath(section);
  return (
    <>
      {items.length > 0 ? <Component items={items} /> : (
        <Notice title="Aucun résultat">Aucun enregistrement ne correspond à la période et aux filtres de cette page.</Notice>
      )}
      {(query.page.cursor || next) && (
        <nav className={styles.actions} aria-label="Pagination">
          {query.page.cursor && <a href={salesHref(path, query)}>Première page</a>}
          {next && <a href={salesHref(path, query, next)}>Page suivante</a>}
        </nav>
      )}
    </>
  );
}

export async function renderSales(section: Section, search?: Promise<SearchParameters>, orderId?: Promise<{ id: string }>) {
  const detail = orderId !== undefined;
  const gate = await authorizeCommerceAdmin();
  if (gate.status === "denied") notFound();

  const content = gate.status === "granted" ? await renderAuthorized(section, search, orderId) : <ReadNotice status={gate.status} />;
  return (
    <SalesShell section={section} detail={detail}>
      {gate.status === "granted" && <p className={styles.badge}>Environnement de test</p>}
      {content}
    </SalesShell>
  );
}

async function renderAuthorized(section: Section, search?: Promise<SearchParameters>, orderId?: Promise<{ id: string }>) {
  if (orderId) {
    const { id } = await orderId;
    const result = await readCommerce((reads, ctx) => reads.orderSheet(ctx, id));
    if (result.status === "denied") notFound();
    return (
      <>
        <a className={styles.back} href={SALES_ROOT + "/commandes"}>← Retour aux commandes</a>
        {result.status !== "ok" ? <ReadNotice status={result.status} />
          : result.data.outcome === "found" ? <OrderSheet data={result.data} /> : <ReadNotice status="unavailable" />}
      </>
    );
  }
  if (section === "tarification") return renderPrices();

  const query = salesQuery((await search) ?? {}, section === "overview" ? undefined : section);
  const result = !query ? { status: "invalid" as const, field: "criteria" }
    : section === "overview" ? await readCommerce((reads, ctx) => reads.summary(ctx, query.period))
      : await readList(section, query);
  if (result.status === "denied") notFound();

  return (
    <>
      <QueryForm section={section} query={result.status === "invalid" ? null : query} />
      {section === "overview"
        ? result.status === "ok" && result.data.outcome === "ok" ? <Overview data={result.data} />
          : <ReadNotice status={result.status === "ok" ? "unavailable" : result.status} />
        : query ? <ListResult section={section} query={query} result={result} /> : <ReadNotice status="invalid" />}
    </>
  );
}

async function renderPrices() {
  const current = await readCommerce((reads, ctx) => reads.currentPrice(ctx));
  if (current.status === "denied") notFound();
  if (current.status === "recovery_locked") return <ReadNotice status="recovery_locked" />;
  const history = await readCommerce((reads, ctx) => reads.priceSnapshots(ctx));
  if (history.status === "denied") notFound();
  if (history.status === "recovery_locked") return <ReadNotice status="recovery_locked" />;
  return (
    <>
      {current.status === "ok" ? (
        <section className={styles.notice}>
          <h2>Tarif courant configuré</h2>
          <p className={styles.price}>{money(current.data.amountMinor, current.data.currency)} TTC</p>
          <p>Paiement unique. Montant attendu dans la configuration de paiement.</p>
        </section>
      ) : <ReadNotice status={current.status} />}
      <Notice title="Qualification Stripe">Cet écran consulte la configuration locale. La qualification du tarif chez Stripe reste à effectuer.</Notice>
      {history.status !== "ok" ? <ReadNotice status={history.status} />
        : history.data.outcome === "ok" ? <PriceHistory data={history.data} /> : <ReadNotice status="unavailable" />}
    </>
  );
}
