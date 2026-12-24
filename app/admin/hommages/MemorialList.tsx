import Link from "next/link";
import type { Skin } from "@/config/skins";
import { loadMemorialList, type OwnedMemorialPage } from "@/lib/admin/memorial-list-session";
import {
  hasFilters,
  listHref,
  type MemorialListCriteria,
  type MemorialListItem,
  type MemorialSearch,
} from "@/lib/admin/memorial-list";
import { formatDay } from "../_components/format-date";
import { ReadingNotice } from "../_components/ReadingNotice";
import { SKIN_LABELS } from "../support-labels";
import styles from "./page.module.css";

/** Mission 12-C.2 — one page of memorials. Read-only. */

const LEVELS: Record<MemorialListItem["level"], string> = {
  free: "Gratuit",
  premium: "Premium",
  unknown: "Non renseignée",
};

const STATUSES: Record<MemorialListItem["publication"], string> = {
  online: "En ligne",
  inPreparation: "En préparation",
  offline: "Hors ligne",
  unknown: "Statut non reconnu",
};

const COLUMNS = [
  "Propriétaire",
  "Offre",
  "Collection",
  "Statut",
  "Création",
  "1re publication",
  "Fin de visibilité",
  "Support",
] as const;

const NUMBER_FORMAT = new Intl.NumberFormat("fr-FR");

function countLabel(count: number, filtered: boolean): string {
  const noun = count > 1 ? "hommages" : "hommage";
  return `${NUMBER_FORMAT.format(count)} ${noun}${filtered ? (count > 1 ? " trouvés" : " trouvé") : ""}`;
}

function Day({ value, absent }: { value: string | null; absent: string }) {
  return value ? <time dateTime={value}>{formatDay(value)}</time> : <span className={styles.muted}>{absent}</span>;
}

/** A long address breaks before its domain rather than anywhere. */
function Email({ value }: { value: string }) {
  const at = value.lastIndexOf("@");
  return <>{value.slice(0, at)}<wbr />{value.slice(at)}</>;
}

/** Roles are explicit: on mobile, CSS turns rows into cards, which would drop them. */
function Row({ item }: { item: OwnedMemorialPage["items"][number] }) {
  const { memorial, level, publication, ownerEmail } = item;
  const cells = [
    ownerEmail ? <Email key="owner" value={ownerEmail} /> : "Non renseigné",
    <span key="level" className={styles.badge} data-level={level}>{LEVELS[level]}</span>,
    SKIN_LABELS[memorial.skin as Skin] ?? "Non reconnue",
    <span key="status" className={styles.badge} data-publication={publication}>{STATUSES[publication]}</span>,
    <Day key="created" value={memorial.createdAt} absent="Inconnue" />,
    <Day key="published" value={memorial.firstPublishedAt} absent="Jamais" />,
    <Day key="until" value={memorial.visibleUntil} absent={publication === "online" ? "Sans échéance" : "Aucune"} />,
    <Link
      key="support"
      href={`/admin?kind=memorialId&q=${memorial.id}#resultats`}
      prefetch={false}
      aria-label={`Voir le dossier de ${ownerEmail ?? "propriétaire non renseigné"}, créé le ${formatDay(memorial.createdAt)}`}
    >
      Voir<span className={styles.cardOnly}> le dossier</span>
    </Link>,
  ];
  return (
    <tr role="row">
      {cells.map((cell, index) => (
        <td key={COLUMNS[index]} role="cell" data-label={COLUMNS[index]}>{cell}</td>
      ))}
    </tr>
  );
}

function Pagination({ criteria, page, pageCount }: { criteria: MemorialListCriteria; page: number; pageCount: number }) {
  if (pageCount === 1) return null;
  return (
    <nav className={styles.pagination} aria-label="Pages de la liste">
      {page > 1 ? <Link href={listHref(criteria, page - 1)} prefetch={false} rel="prev">Précédente</Link> : <span />}
      <p>Page {page} sur {pageCount}</p>
      {page < pageCount ? <Link href={listHref(criteria, page + 1)} prefetch={false} rel="next">Suivante</Link> : <span />}
    </nav>
  );
}

export function MemorialListLoading() {
  return <p className={styles.muted} role="status">Lecture des hommages…</p>;
}

export async function MemorialList({ criteria, search }: { criteria: MemorialListCriteria; search: MemorialSearch | null }) {
  const outcome = await loadMemorialList(criteria, search);
  // Unreachable in practice: the page gate already ran.
  if (outcome.status === "denied") return <p className={styles.message} role="alert">Accès refusé.</p>;
  if (outcome.status !== "ready") return <ReadingNotice status={outcome.status} />;

  const { items, count, page, pageCount } = outcome.value;
  const filtered = hasFilters(criteria);
  if (count === 0) {
    return (
      <div className={styles.message} role="status">
        <p className={styles.messageTitle}>
          {filtered ? "Aucun hommage ne correspond à ces critères." : "Aucun hommage pour le moment."}
        </p>
        {filtered ? <p>Modifiez les critères ou réinitialisez les filtres.</p> : null}
      </div>
    );
  }

  return (
    <>
      <h2 className={styles.count}>{countLabel(count, filtered)}</h2>
      <table className={styles.table} role="table" aria-label="Hommages">
        <thead role="rowgroup">
          <tr role="row">
            {COLUMNS.map((column) => <th key={column} role="columnheader" scope="col">{column}</th>)}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {items.map((item) => <Row key={item.memorial.id} item={item} />)}
        </tbody>
      </table>
      <Pagination criteria={criteria} page={page} pageCount={pageCount} />
    </>
  );
}
