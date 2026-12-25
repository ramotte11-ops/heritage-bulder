import { authorizeCommerceAdmin, readCommerce } from "@/lib/admin/commerce-access";
import type {
  AdminJson, AdminReadResult, IncidentListQuery, OrderListQuery, PaymentListQuery,
} from "@/lib/commerce/admin/admin-reads";
import { EnvironmentBadge, Notice, QueryForm, ReadNotice, SalesShell, SALES_ROOT, salesPath, type Section } from "./components";
import { denySales } from "./denied";
import { rows } from "./display";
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
      {section === "commandes" && (
        <a className={styles.back} href={SALES_ROOT + "/tarification/instantanes"}>Instantanés tarifaires des commandes</a>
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

export async function renderSales(section: Exclude<Section, "tarification">, search?: Promise<SearchParameters>, orderId?: Promise<{ id: string }>) {
  const detail = orderId !== undefined;
  const gate = await authorizeCommerceAdmin();
  if (gate.status === "denied") return denySales();

  const content = gate.status === "granted" ? await renderAuthorized(section, search, orderId) : <ReadNotice status={gate.status} />;
  return (
    <SalesShell section={section} detail={detail}>
      {gate.status === "granted" && <EnvironmentBadge />}
      {content}
    </SalesShell>
  );
}

async function renderAuthorized(section: Exclude<Section, "tarification">, search?: Promise<SearchParameters>, orderId?: Promise<{ id: string }>) {
  if (orderId) {
    const { id } = await orderId;
    const result = await readCommerce((reads, ctx) => reads.orderSheet(ctx, id));
    if (result.status === "denied") return denySales();
    return (
      <>
        <a className={styles.back} href={SALES_ROOT + "/commandes"}>← Retour aux commandes</a>
        {result.status !== "ok" ? <ReadNotice status={result.status} />
          : result.data.outcome === "found" ? <OrderSheet data={result.data} /> : <ReadNotice status="unavailable" />}
      </>
    );
  }
  const query = salesQuery((await search) ?? {}, section === "overview" ? undefined : section);
  const result = !query ? { status: "invalid" as const, field: "criteria" }
    : section === "overview" ? await readCommerce((reads, ctx) => reads.summary(ctx, query.period))
      : await readList(section, query);
  if (result.status === "denied") return denySales();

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

export async function renderOrderPriceSnapshots() {
  const grant = await authorizeCommerceAdmin();
  if (grant.status === "denied") return denySales();
  const result = grant.status === "granted" ? await readCommerce((reads, ctx) => reads.priceSnapshots(ctx)) : grant;
  if (result.status === "denied") return denySales();
  return (
    <SalesShell section="tarification">
      <a className={styles.back} href={SALES_ROOT + "/commandes"}>← Retour aux commandes</a>
      {result.status !== "ok" ? <ReadNotice status={result.status} />
        : result.data.outcome === "ok" ? <PriceHistory data={result.data} /> : <ReadNotice status="unavailable" />}
    </SalesShell>
  );
}
