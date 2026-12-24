import { loadServicesHealth } from "@/lib/admin/services-health-session";
import type { HealthStatus, ServiceHealth, ServiceId } from "@/lib/admin/services-health";
import { formatDate } from "../_components/format-date";
import { refreshServicesHealthAction } from "./actions";
import { RefreshButton } from "./RefreshButton";
import styles from "./page.module.css";

/** Mission 12-C.3 — the state of each service, in plain French. */

const SERVICES: Record<ServiceId, { name: string; contact: string }> = {
  site: { name: "Site public et création d’hommages", contact: "Chef 12, administration" },
  database: { name: "Base de données (Supabase)", contact: "Chef 12, administration" },
  media: { name: "Photos des familles (Supabase)", contact: "Chef 12, administration" },
  video: { name: "Service vidéo (Mux)", contact: "Chef 10, commerce et vidéo" },
  payment: { name: "Service de paiement (Stripe)", contact: "Chef 10, commerce et vidéo" },
  backups: { name: "Sauvegardes", contact: "Chefs 11 et 15, sauvegarde et maintenance" },
  register: { name: "Registre indépendant des suppressions", contact: "Chefs 11 et 15, sauvegarde et maintenance" },
};

const STATUS: Record<HealthStatus, { label: string; mark: string }> = {
  green: { label: "Opérationnel", mark: "✓" },
  orange: { label: "Vigilance nécessaire", mark: "!" },
  red: { label: "Incident constaté", mark: "✕" },
  grey: { label: "État non vérifié", mark: "?" },
};

/** The most serious first; "everything works" only when every service was observed. */
export function summaryOf(services: readonly ServiceHealth[]): string {
  const count = (status: HealthStatus) => services.filter((service) => service.status === status).length;
  const [red, orange, grey] = [count("red"), count("orange"), count("grey")];
  const parts = [
    red > 0 ? `${red} ${red > 1 ? "incidents constatés" : "incident constaté"}` : "",
    orange > 0 ? `${orange} ${orange > 1 ? "services demandent" : "service demande"} votre vigilance` : "",
    grey > 0 ? `${grey} ${grey > 1 ? "services non vérifiés" : "service non vérifié"}` : "",
  ].filter(Boolean);
  return parts.length > 0 ? `${parts.join(", ")}.` : "Tous les services contrôlés sont opérationnels.";
}

export function ServicesHealthLoading() {
  return <p className={styles.muted} role="status">Contrôle des services en cours…</p>;
}

function Service({ service: { id, status, explanation, lastReliableAt } }: { service: ServiceHealth }) {
  return (
    <li className={styles.service} data-status={status}>
      <h2>{SERVICES[id].name}</h2>
      <p className={styles.status}>
        <span aria-hidden="true">{STATUS[status].mark}</span>
        {STATUS[status].label}
      </p>
      <p>{explanation}</p>
      <dl className={styles.facts}>
        <div>
          <dt>Dernier contrôle fiable</dt>
          <dd>{lastReliableAt ? <time dateTime={lastReliableAt}>{formatDate(lastReliableAt)}</time> : "Aucun à ce jour"}</dd>
        </div>
        {status === "green" ? null : (
          <div>
            <dt>À contacter</dt>
            <dd>{SERVICES[id].contact}</dd>
          </div>
        )}
      </dl>
    </li>
  );
}

export async function ServicesHealth() {
  const outcome = await loadServicesHealth();
  // Unreachable in practice: the page gate already ran.
  if (outcome.status === "denied") return <p role="alert">Accès refusé.</p>;
  const { checkedAt, services } = outcome.snapshot;

  return (
    <div className={styles.health}>
      <div className={styles.overview}>
        <div role="status">
          <p className={styles.summary}>{summaryOf(services)}</p>
          <p className={styles.muted}>Contrôle du <time dateTime={checkedAt}>{formatDate(checkedAt)}</time></p>
        </div>
        <form action={refreshServicesHealthAction}>
          <RefreshButton />
        </form>
      </div>
      <ul className={styles.services} role="list">
        {services.map((service) => <Service key={service.id} service={service} />)}
      </ul>
      <details className={styles.details}>
        <summary>Comment lire ces états</summary>
        <ul>
          <li>Vert : le service a répondu normalement au moment du contrôle. Ce n’est pas une garantie pour la suite.</li>
          <li>Orange : le service répond, mais un point demande votre attention.</li>
          <li>Rouge : le contrôle a constaté un problème.</li>
          <li>Gris : l’état n’a pas pu être établi. Cela ne veut pas dire que tout fonctionne.</li>
          <li>Les contrôles se font à l’ouverture de cette page et avec le bouton, au plus une fois toutes les 30 secondes. Un résultat de moins de dix minutes peut être réaffiché.</li>
          <li>Aucun paiement, aucun envoi ni aucune modification n’est effectué pendant un contrôle.</li>
        </ul>
      </details>
    </div>
  );
}
