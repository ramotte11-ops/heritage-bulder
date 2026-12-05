import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminForRequest } from "@/lib/admin/admin-session";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";

const pictograms = {
  home: <path d="M3 10.5 12 3l9 7.5M5 10v10h5v-6h4v6h5V10" />,
  support: <><circle cx="10.5" cy="10.5" r="5.5" /><path d="m15 15 4.5 4.5" /></>,
  atelier: <><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="M3.5 9.5h17M9.5 9.5V19" /></>,
};

function Pictogram({ name }: { name: keyof typeof pictograms }) {
  return (
    <svg
      className={styles.pictogram}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {pictograms[name]}
    </svg>
  );
}

const tools = [
  {
    href: "/admin",
    label: "Recherche support",
    title: "Recherche support",
    description: "Retrouvez un dossier par adresse e‑mail, identifiant ou référence Etsy.",
    icon: "support",
  },
  {
    href: "/admin/atelier",
    label: "Atelier",
    title: "Atelier HERITAGE",
    description: "Consultez les aperçus des rubriques de l’hommage Intemporel.",
    icon: "atelier",
  },
] as const;

export default async function AdminHomePage() {
  const gate = await requireAdminForRequest();
  if (gate.status !== "granted") notFound();

  return (
    <div className={styles.page} lang="fr">
      <a className={styles.skipLink} href="#contenu-administratif">Aller au contenu</a>
      <aside className={styles.sidebar}>
        <p className={styles.wordmark}>HERITAGE HOMMAGE</p>
        <nav className={styles.navigation} aria-label="Navigation administrative">
          <Link href="/admin/accueil" aria-current="page" prefetch={false}>
            <Pictogram name="home" />
            <span>Accueil</span>
          </Link>
          {tools.map(({ href, label, icon }) => (
            <Link key={href} href={href} prefetch={false}>
              <Pictogram name={icon} />
              <span>{label}</span>
            </Link>
          ))}
        </nav>
      </aside>

      <main className={styles.content} id="contenu-administratif" tabIndex={-1}>
        <header className={styles.heading}>
          <h1>Mon administration</h1>
        </header>
        <ul className={styles.cards} role="list" aria-label="Raccourcis administratifs">
          {tools.map(({ href, title, description, icon }) => (
            <li key={href}>
              <Link className={styles.card} href={href} prefetch={false}>
                <span className={styles.cardIcon}><Pictogram name={icon} /></span>
                <h2>{title}</h2>
                <span className={styles.arrow} aria-hidden="true">→</span>
                <p>{description}</p>
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
