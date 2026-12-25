import Link from "next/link";
import type { GiftStatus, PremiumGift, PremiumGiftPage } from "@/lib/admin/premium-gifts";
import { formatDay } from "../_components/format-date";
import styles from "./page.module.css";

const STATUSES: Record<GiftStatus, string> = {
  available: "Disponible",
  redeemed: "Utilisé",
  held: "Utilisé, à vérifier",
  expired: "Expiré",
  revoked: "Révoqué",
};

const COLUMNS = ["Création", "Statut", "Valable jusqu’au", "Utilisation", "Hommage"] as const;
const NUMBER_FORMAT = new Intl.NumberFormat("fr-FR");
const pageHref = (page: number) => (page > 1 ? `/admin/cadeaux?page=${page}` : "/admin/cadeaux");

function Day({ value }: { value: string }) {
  return <time dateTime={value}>{formatDay(value)}</time>;
}

function Dossier({ gift: { memorial, createdAt } }: { gift: PremiumGift }) {
  if (!memorial) return <span className={styles.muted}>Aucun<span className={styles.cardOnly}> hommage</span></span>;
  if (memorial.deleted) return <span className={styles.muted}>Supprimé<span className={styles.cardOnly}> (hommage)</span></span>;
  return (
    <Link
      href={`/admin?kind=memorialId&q=${memorial.id}#resultats`}
      prefetch={false}
      aria-label={`Voir le dossier de l’hommage offert le ${formatDay(createdAt)}`}
    >
      Voir le dossier
    </Link>
  );
}

function Row({ gift }: { gift: PremiumGift }) {
  const cells = [
    <Day key="created" value={gift.createdAt} />,
    <span key="status" className={styles.badge} data-status={gift.status}>{STATUSES[gift.status]}</span>,
    <Day key="expires" value={gift.expiresAt} />,
    gift.usedAt ? <Day key="used" value={gift.usedAt} /> : <span key="used" className={styles.muted}>Pas encore</span>,
    <Dossier key="dossier" gift={gift} />,
  ];
  return (
    <tr role="row">
      {cells.map((cell, index) => <td key={COLUMNS[index]} role="cell" data-label={COLUMNS[index]}>{cell}</td>)}
    </tr>
  );
}

export function GiftFigures({ gifts }: { gifts: PremiumGiftPage }) {
  const others = [
    gifts.expired > 0 ? `${NUMBER_FORMAT.format(gifts.expired)} expiré${gifts.expired > 1 ? "s" : ""}` : null,
    gifts.revoked > 0 ? `${NUMBER_FORMAT.format(gifts.revoked)} révoqué${gifts.revoked > 1 ? "s" : ""}` : null,
  ].filter((text) => text !== null);
  return (
    <section aria-label="Chiffres des cadeaux" className={styles.summary}>
      <dl className={styles.figures}>
        {([["Créés", gifts.created], ["Utilisés", gifts.used], ["Disponibles", gifts.available]] as const).map(([label, count]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{NUMBER_FORMAT.format(count)}</dd>
          </div>
        ))}
      </dl>
      <p className={styles.muted}>
        {others.length > 0 ? `Également : ${others.join(" et ")}. ` : ""}
        Un cadeau n’est pas une vente : il ne compte ni dans les ventes ni dans le chiffre d’affaires.
      </p>
    </section>
  );
}

export function GiftHistory({ gifts: { items, page, pageCount } }: { gifts: PremiumGiftPage }) {
  return (
    <section className={styles.history} aria-labelledby="historique">
      <h2 id="historique">Historique</h2>
      {items.length === 0 ? <p className={styles.message}>Aucun cadeau pour le moment.</p> : (
        <table className={styles.table} role="table" aria-labelledby="historique">
          <thead role="rowgroup">
            <tr role="row">{COLUMNS.map((column) => <th key={column} role="columnheader" scope="col">{column}</th>)}</tr>
          </thead>
          <tbody role="rowgroup">{items.map((gift) => <Row key={gift.id} gift={gift} />)}</tbody>
        </table>
      )}
      {pageCount > 1 ? (
        <nav className={styles.pagination} aria-label="Pages de l’historique">
          {page > 1 ? <Link href={pageHref(page - 1)} prefetch={false} rel="prev">Précédente</Link> : <span />}
          <p>Page {page} sur {pageCount}</p>
          {page < pageCount ? <Link href={pageHref(page + 1)} prefetch={false} rel="next">Suivante</Link> : <span />}
        </nav>
      ) : null}
    </section>
  );
}
