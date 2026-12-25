import type { ReactNode } from "react";
import { AdminShell } from "../_components/AdminShell";
import { filters, type ListSection, type SalesQuery } from "./query";
import styles from "./page.module.css";

export const SALES_ROOT = "/admin/ventes";

const sections = {
  overview: { path: SALES_ROOT, label: "Vue d’ensemble", title: "Ventes" },
  commandes: { path: SALES_ROOT + "/commandes", label: "Commandes", title: "Commandes" },
  paiements: { path: SALES_ROOT + "/paiements", label: "Paiements", title: "Paiements" },
  incidents: { path: SALES_ROOT + "/incidents", label: "Incidents", title: "Incidents" },
  tarification: { path: SALES_ROOT + "/tarification", label: "Tarification", title: "Tarification" },
};

export type Section = keyof typeof sections;

export function salesPath(section: Section): string {
  return sections[section].path;
}

export function SalesShell({ section, detail = false, children }: {
  section: Section;
  detail?: boolean;
  children: ReactNode;
}) {
  return (
    <AdminShell current="/admin/ventes" title={detail ? "Fiche de commande" : sections[section].title}>
      <div className={styles.flow}>
        <nav className={styles.tabs} aria-label="Consultations commerciales">
          {Object.entries(sections).map(([key, { path, label }]) => (
            <a key={key} href={path} aria-current={key === section ? (detail ? "location" : "page") : undefined}>
              {label}
            </a>
          ))}
        </nav>
        {children}
      </div>
    </AdminShell>
  );
}

export function Notice({ title, children }: { title: string; children: ReactNode }) {
  return <section className={styles.notice}><h2>{title}</h2><p>{children}</p></section>;
}

/** L'environnement réellement configuré : jamais « test » affiché sur des paiements réels. */
export function EnvironmentBadge() {
  return (
    <p className={styles.badge}>
      {process.env.HERITAGE_COMMERCE_ENVIRONMENT === "live" ? "Paiements réels" : "Environnement de test"}
    </p>
  );
}

export type FailureStatus = "denied" | "recovery_locked" | "unavailable" | "invalid" | "not_found" | "not_configured";

export function ReadNotice({ status }: { status: FailureStatus }) {
  const messages = {
    denied: ["Accès refusé", "Vous ne disposez pas des autorisations nécessaires pour cette consultation."],
    recovery_locked: ["Consultation suspendue", "Les lectures commerciales reprendront après la validation de la restauration."],
    unavailable: ["Consultation indisponible", "La source commerciale ne répond pas. Réessayez ultérieurement."],
    invalid: ["Critères invalides", "Vérifiez les dates, les filtres et la référence exacte. La période peut couvrir 366 jours au maximum."],
    not_found: ["Commande introuvable", "Aucune commande ne correspond à cette référence."],
    not_configured: ["Tarif courant absent", "Aucun montant n’est disponible dans la configuration de paiement de cet environnement."],
  } as const;

  const [title, message] = messages[status];
  return <Notice title={title}>{message}</Notice>;
}

export function QueryForm({ section, query }: { section: "overview" | ListSection; query: SalesQuery | null }) {
  const values = query?.values ?? {};
  return (
    <form method="get" action={salesPath(section)} className={styles.notice}>
      <fieldset className={styles.filters}>
        <legend>{section === "overview" ? "Période de consultation" : "Filtrer les résultats"}</legend>
        <label>Du <input type="date" name="du" defaultValue={values.du} required /></label>
        <label>Au (inclus) <input type="date" name="au" defaultValue={values.au} required /></label>
        {section !== "overview" && filters[section].map(({ name, label, options, maxLength }) => (
          <label key={name}>
            {label}
            {options ? (
              <select name={name} defaultValue={values[name] ?? ""}>
                <option value="">Tous</option>
                {Object.entries(options).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
              </select>
            ) : <input name={name} defaultValue={values[name]} maxLength={maxLength} autoComplete="off" />}
          </label>
        ))}
      </fieldset>
      <div className={styles.actions}>
        <button type="submit">{section === "overview" ? "Afficher la période" : "Appliquer les filtres"}</button>
        <a href={salesPath(section)}>Réinitialiser</a>
      </div>
      <p className={styles.note}>Les jours sont comptés à l’heure de Paris.</p>
    </form>
  );
}

export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className={styles.facts}>
      {items.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}

export function SalesTable({ title, headings, lines }: {
  title: string;
  headings: string[];
  lines: ReactNode[][];
}) {
  return (
    <div className={styles.table}>
      <table role="table">
        <caption>{title}</caption>
        <thead role="rowgroup">
          <tr role="row">{headings.map((heading) => <th key={heading} role="columnheader" scope="col">{heading}</th>)}</tr>
        </thead>
        <tbody role="rowgroup">
          {lines.map(([first, ...rest], index) => (
            <tr role="row" key={index}>
              <th role="rowheader" scope="row">{first}</th>
              {rest.map((cell, index) => (
                <td role="cell" key={index}>
                  <span className={styles.cellLabel} aria-hidden="true">{headings[index + 1]}</span>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
