import { SERVICES } from "@/lib/admin/services-health";
import { isOpen, pulseOf, WATCH_INTERVAL_MINUTES, type MailStatus, type TechnicalIncident, type WatchState } from "@/lib/admin/technical-watch";
import { loadTechnicalWatch } from "@/lib/admin/technical-watch-session";
import { formatParisDate } from "../_components/format-date";
import styles from "./page.module.css";

/** Mission 12-C.4-B — what the scheduled watch last recorded, and whether it is still alive. */

const RECENT = 5;

const MAIL: Record<MailStatus, string> = {
  off: "Les alertes par e-mail ne sont pas activées : les incidents s’affichent uniquement dans l’administration.",
  ready: "Les incidents et leur résolution vous sont envoyés par e-mail.",
  incomplete: "Les alertes par e-mail sont activées, mais leur configuration est incomplète : aucun message ne part.",
  failing: "Le dernier e-mail d’alerte n’a pas pu partir. Un nouvel essai est fait à chaque passage.",
};

const LEVELS = { vigilance: "Vigilance", incident: "Incident", resolved: "Incident résolu", stopped: "Suivi terminé" };

export function TechnicalWatchLoading() {
  return <p className={styles.muted} role="status">Lecture de la surveillance automatique…</p>;
}

function Incident({ incident: { service, vigilanceAt, incidentAt, closedAt, outcome, explanation } }: { incident: TechnicalIncident }) {
  const level = outcome ?? (incidentAt ? "incident" : "vigilance");
  const detectedAt = incidentAt ?? vigilanceAt!;
  return (
    <li data-level={level}>
      <h3>{LEVELS[level]} : {SERVICES[service].name}</h3>
      <p>{explanation}</p>
      <p className={styles.muted}>
        Détecté le <time dateTime={detectedAt}>{formatParisDate(detectedAt)}</time>.{" "}
        {closedAt
          ? <>{outcome === "resolved" ? "Résolu le" : "Service désactivé le"} <time dateTime={closedAt}>{formatParisDate(closedAt)}</time>.</>
          : <>À contacter : {SERVICES[service].contact}.</>}
      </p>
    </li>
  );
}

function Running({ state, now }: { state: WatchState; now: Date }) {
  const { checkedAt, incidents, mail } = state;
  const silent = pulseOf(state, now) === "silent";
  const latestFirst = [...incidents].reverse();
  const open = latestFirst.filter(isOpen);
  const closed = latestFirst.filter((incident) => !isOpen(incident)).slice(0, RECENT);
  return (
    <>
      <p role={silent ? "alert" : undefined} className={silent ? styles.warning : undefined}>
        {silent
          ? "La surveillance automatique ne fonctionne plus : aucune alerte ne peut vous parvenir. Contactez le Chef 12."
          : `HERITAGE se contrôle toutes les ${WATCH_INTERVAL_MINUTES} minutes.`}{" "}
        Dernier passage le <time dateTime={checkedAt}>{formatParisDate(checkedAt)}</time>.
      </p>
      {silent ? null : <p className={mail === "incomplete" || mail === "failing" ? styles.warning : undefined}>{MAIL[mail]}</p>}
      {open.length === 0
        ? <p>{silent ? "Aucun incident n’était en cours au dernier passage." : "Aucun incident en cours."}</p>
        : <ul className={styles.incidents} role="list">{open.map((incident) => <Incident key={incident.id} incident={incident} />)}</ul>}
      {closed.length === 0 ? null : (
        <details className={styles.details}>
          <summary>Derniers incidents terminés</summary>
          <ul className={styles.incidents} role="list">{closed.map((incident) => <Incident key={incident.id} incident={incident} />)}</ul>
        </details>
      )}
    </>
  );
}

export async function TechnicalWatch({ now = new Date() }: { now?: Date }) {
  const outcome = await loadTechnicalWatch();
  // Unreachable in practice: the page gate already ran.
  if (outcome.status === "denied") return null;
  return (
    <section className={styles.watch} aria-labelledby="surveillance">
      <h2 id="surveillance">Surveillance automatique</h2>
      {outcome.status === "error" ? <p role="alert">L’état de la surveillance n’a pas pu être lu. Rechargez la page dans quelques instants.</p>
        : outcome.status === "unavailable" || outcome.value === null
          ? <p>La surveillance automatique n’est pas activée : les contrôles se font uniquement quand cette page est ouverte.</p>
          : <Running state={outcome.value} now={now} />}
    </section>
  );
}
