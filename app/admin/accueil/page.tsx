import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireAdminForRequest } from "@/lib/admin/admin-session";
import { AdminPictogram, AdminShell } from "../_components/AdminShell";
import { Dashboard, DashboardLoading } from "./Dashboard";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";

const tools = [
  {
    href: "/admin",
    title: "Recherche support",
    description: "Retrouvez un dossier par adresse e‑mail, identifiant ou référence Etsy.",
    icon: "support",
  },
  {
    href: "/admin/atelier",
    title: "Atelier HERITAGE",
    description: "Consultez les aperçus des rubriques de l’hommage Intemporel.",
    icon: "atelier",
  },
] as const;

export default async function AdminHomePage() {
  const gate = await requireAdminForRequest();
  if (gate.status !== "granted") notFound();

  return (
    <AdminShell current="/admin/accueil" title="Mon administration">
      <Suspense fallback={<DashboardLoading />}>
        <Dashboard />
      </Suspense>
      <ul className={styles.cards} role="list" aria-label="Raccourcis administratifs">
        {tools.map(({ href, title, description, icon }) => (
          <li key={href}>
            <Link className={styles.card} href={href} prefetch={false}>
              <span className={styles.cardIcon}><AdminPictogram name={icon} /></span>
              <h2>{title}</h2>
              <span className={styles.arrow} aria-hidden="true">→</span>
              <p>{description}</p>
            </Link>
          </li>
        ))}
      </ul>
    </AdminShell>
  );
}
