import Link from "next/link";
import type { ReactNode } from "react";
import { loadAdminDashboard, type Reading } from "@/lib/admin/dashboard-session";
import type { DashboardCounters, DashboardEvent } from "@/lib/admin/dashboard";
import { formatDate } from "../_components/format-date";
import styles from "./dashboard.module.css";

/** Mission 12-C.1 — figures and recent activity. Read-only. */

const EVENT_LABELS: Record<DashboardEvent["type"], string> = {
  created: "Hommage créé",
  published: "Hommage publié pour la première fois",
  activated: "Droit Premium activé",
};

const NUMBER_FORMAT = new Intl.NumberFormat("fr-FR");

function ReadingNotice({ status }: { status: "unavailable" | "error" }) {
  return status === "error" ? (
    <div className={styles.notice} data-tone="alert" role="alert">
      <p className={styles.noticeTitle}>La lecture a échoué.</p>
      <p>Aucune donnée n’est affichée. Rechargez la page dans quelques instants.</p>
    </div>
  ) : (
    <div className={styles.notice} role="status">
      <p className={styles.noticeTitle}>Information indisponible.</p>
      <p>Cet environnement ne fournit pas les données nécessaires. Ce n’est pas un résultat nul.</p>
    </div>
  );
}

const PERCENT_FORMAT = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 1 });

/** Rounding never turns "a few" into 0 %, nor "nearly all" into 100 %. */
function formatShare(share: number): string {
  if (share > 0 && share < 0.001) return `< ${PERCENT_FORMAT.format(0.001)}`;
  if (share < 1 && share > 0.999) return `> ${PERCENT_FORMAT.format(0.999)}`;
  return PERCENT_FORMAT.format(share);
}

/**
 * Each bar is the row's share of `total`, on the same 0–100 % track. The
 * figures beside it say the same thing in text, so the bar is decorative
 * for assistive technologies. With no memorial at all there is no share to
 * compute: the zeros stay, without a percentage.
 */
function Breakdown({ title, total, rows }: { title: string; total: number; rows: [label: string, count: number][] }) {
  return (
    <section className={styles.panel}>
      <h3>{title}</h3>
      <dl className={styles.rows}>
        {rows.map(([label, count]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className={styles.count}>{NUMBER_FORMAT.format(count)}</dd>
            {total > 0 ? <dd className={styles.share}>{formatShare(count / total)}</dd> : null}
            <dd className={styles.track} aria-hidden="true">
              {count > 0 ? <span style={{ inlineSize: `${(count / total) * 100}%` }} /> : null}
            </dd>
          </div>
        ))}
      </dl>
      {total === 0 ? <p className={styles.empty}>Aucun hommage à répartir pour le moment.</p> : null}
    </section>
  );
}

/** A remainder is listed only when it exists; the named rows always are. */
function remainder(label: string, count: number): [string, number][] {
  return count > 0 ? [[label, count]] : [];
}

function Counters({ counters }: { counters: DashboardCounters }) {
  const { total, level, publication, collection } = counters;
  return (
    <>
      <div className={styles.figures}>
        <p className={styles.total}>
          <strong>{NUMBER_FORMAT.format(total)}</strong>{" "}
          <span>{total > 1 ? "hommages au total" : "hommage au total"}</span>
        </p>
        <Breakdown
          title="Offre"
          total={total}
          rows={[["Gratuits", level.free], ["Premium", level.premium], ...remainder("Non renseignée", level.unknown)]}
        />
        <Breakdown
          title="Publication"
          total={total}
          rows={[
            ["En ligne", publication.online],
            ["En préparation", publication.inPreparation],
            ["Hors ligne", publication.offline],
            ...remainder("Statut non reconnu", publication.unknown),
          ]}
        />
        <Breakdown
          title="Collection"
          total={total}
          rows={[
            ["Intemporel", collection.intemporel],
            ["Épure", collection.epure],
            ...remainder("Autres identités", collection.other),
          ]}
        />
      </div>
      <details className={styles.details}>
        <summary>Comment lire ces chiffres</summary>
        <ul>
          <li>Chaque hommage compte une seule fois par bloc. Chaque bloc totalise tous les hommages.</li>
          <li>Pourcentages et barres : part du total, arrondie au dixième.</li>
          <li>Les hommages supprimés définitivement sont exclus.</li>
          <li>Offre : niveau actuel. Un hommage gratuit passé en Premium compte uniquement en Premium.</li>
          <li>En ligne : la page publique est consultable en ce moment.</li>
          <li>En préparation : jamais publié et encore modifiable ou récupérable par la famille.</li>
          <li>
            Hors ligne : publié puis retiré, gardé privé, en modification, archivé ou arrivé en fin de
            visibilité, ainsi que les brouillons gratuits dont le délai est dépassé.
          </li>
          <li>Collection : choix actuel de la famille, publié ou non.</li>
        </ul>
      </details>
    </>
  );
}

function Activity({ events }: { events: DashboardEvent[] }) {
  if (events.length === 0) return <p className={styles.notice}>Aucune activité enregistrée.</p>;
  return (
    <ol className={styles.activity} role="list">
      {events.map(({ type, at, reference }) => (
        <li key={`${type}-${reference.id}`}>
          <span className={styles.event}>{EVENT_LABELS[type]}</span>
          <time dateTime={at}>{formatDate(at)}</time>
          <Link
            href={`/admin?kind=${reference.kind}&q=${reference.id}#resultats`}
            prefetch={false}
            aria-label={`Voir le dossier : ${EVENT_LABELS[type]}, ${formatDate(at)}`}
          >
            Voir le dossier
          </Link>
        </li>
      ))}
    </ol>
  );
}

function Panel<T>({ reading, children }: { reading: Reading<T>; children: (value: T) => ReactNode }) {
  return reading.status === "ready" ? children(reading.value) : <ReadingNotice status={reading.status} />;
}

export function DashboardLoading() {
  return <p className={styles.loading} role="status">Lecture des indicateurs…</p>;
}

export async function Dashboard() {
  const dashboard = await loadAdminDashboard();
  // Unreachable in practice: the page gate already ran.
  if (dashboard.status === "denied") return <p className={styles.notice} role="alert">Accès refusé.</p>;

  return (
    <div className={styles.dashboard}>
      <section className={styles.section} aria-labelledby="indicateurs">
        <header>
          <h2 id="indicateurs">Vos hommages</h2>
          {dashboard.counters.status === "ready" ? (
            <p className={styles.muted}>Situation au {formatDate(dashboard.readAt)}</p>
          ) : null}
        </header>
        <Panel reading={dashboard.counters}>{(counters) => <Counters counters={counters} />}</Panel>
      </section>
      <section className={styles.section} aria-labelledby="activite">
        <header>
          <h2 id="activite">Activité récente</h2>
          <p className={styles.muted}>
            Les dix derniers événements au plus : créations, activations de droits Premium et premières publications.
          </p>
        </header>
        <Panel reading={dashboard.activity}>{(events) => <Activity events={events} />}</Panel>
      </section>
    </div>
  );
}
