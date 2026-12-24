import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminForRequest } from "@/lib/admin/admin-session";
import { hasFilters, parseCriteria, type RawParams } from "@/lib/admin/memorial-list";
import { AdminShell } from "../_components/AdminShell";
import { MemorialList, MemorialListLoading } from "./MemorialList";
import styles from "./page.module.css";

/**
 * Mission 12-C.2 — every memorial, for consultation. Same gate and same
 * 404 as the rest of the administration; a search is a GET and changes
 * nothing. There is no mutation on this page.
 */
export const dynamic = "force-dynamic";

const SELECTS = [
  { name: "offre", label: "Offre", options: [["", "Toutes"], ["gratuit", "Gratuit"], ["premium", "Premium"]] },
  { name: "collection", label: "Collection", options: [["", "Toutes"], ["intemporel", "Intemporel"], ["epure", "Épure"]] },
  {
    name: "statut",
    label: "Statut",
    options: [["", "Tous"], ["en-preparation", "En préparation"], ["en-ligne", "En ligne"], ["hors-ligne", "Hors ligne"]],
  },
  { name: "tri", label: "Tri par création", options: [["recents", "Plus récents"], ["anciens", "Plus anciens"]] },
] as const;

const INVALID_MESSAGES = {
  search: {
    title: "Cette recherche n’est pas valide.",
    detail: "Saisissez une adresse email complète, par exemple nom@domaine.fr, ou un identifiant complet.",
  },
  filter: { title: "Ce filtre n’est pas valide.", detail: "Aucune liste n’est affichée. Réinitialisez les filtres." },
};

function text(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

export default async function AdminMemorialsPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  const gate = await requireAdminForRequest();
  if (gate.status !== "granted") notFound();

  const params = await searchParams;
  const parsed = parseCriteria(params);
  const resettable = parsed.status === "invalid" || hasFilters(parsed.criteria) || parsed.criteria.tri !== "recents";
  // A new list, a new form and a new loading state: nothing typed for the
  // previous address may stay displayed beside another one's results.
  const key = JSON.stringify(params);

  return (
    <AdminShell current="/admin/hommages" title="Hommages">
      <div className={styles.flow}>
        <form key={key} className={styles.form} method="get" action="/admin/hommages#resultats">
          <label className={`${styles.field} ${styles.search}`}>
            <span>Email du propriétaire ou identifiant</span>
            <input name="q" type="text" defaultValue={text(params.q)} autoComplete="off" autoCapitalize="none" spellCheck={false} />
          </label>
          {SELECTS.map(({ name, label, options }) => (
            <label key={name} className={styles.field}>
              <span>{label}</span>
              <select name={name} defaultValue={text(params[name])}>
                {options.map(([value, option]) => <option key={value} value={value}>{option}</option>)}
              </select>
            </label>
          ))}
          <div className={styles.actions}>
            <button type="submit">Afficher</button>
            {resettable ? <Link href="/admin/hommages" prefetch={false}>Réinitialiser les filtres</Link> : null}
          </div>
        </form>

        <section className={styles.results} id="resultats" aria-label="Liste des hommages">
          {parsed.status === "invalid" ? (
            <div className={styles.message} data-tone="alert" role="alert">
              <p className={styles.messageTitle}>{INVALID_MESSAGES[parsed.reason].title}</p>
              <p>{INVALID_MESSAGES[parsed.reason].detail}</p>
            </div>
          ) : (
            <Suspense key={key} fallback={<MemorialListLoading />}>
              <MemorialList criteria={parsed.criteria} search={parsed.search} />
            </Suspense>
          )}
        </section>
      </div>
    </AdminShell>
  );
}
