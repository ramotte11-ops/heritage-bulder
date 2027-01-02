import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import styles from "../accueil/page.module.css";
import { LinkPending } from "./LinkPending";
import { BellPictogram, NotificationBell, NotificationBellLoading } from "./NotificationBell";

const pictograms = {
  home: <path d="M3 10.5 12 3l9 7.5M5 10v10h5v-6h4v6h5V10" />,
  support: <><circle cx="10.5" cy="10.5" r="5.5" /><path d="m15 15 4.5 4.5" /></>,
  security: <><rect x="5" y="10.5" width="14" height="9.5" rx="2" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></>,
  atelier: <><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="M3.5 9.5h17M9.5 9.5V19" /></>,
};

export function AdminPictogram({ name }: { name: keyof typeof pictograms }) {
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

const links = [
  { href: "/admin/accueil", label: "Accueil", icon: <AdminPictogram name="home" /> },
  { href: "/admin/hommages", label: "Hommages", icon: <span className={styles.pictogram} aria-hidden="true">≡</span> },
  {
    href: "/admin/musique",
    label: "Musique",
    icon: (
      <svg className={styles.pictogram} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9.5 17.5V6.5l9-2v11M9.5 17.5a2.5 2 0 1 1-5 0 2.5 2 0 0 1 5 0M18.5 15.5a2.5 2 0 1 1-5 0 2.5 2 0 0 1 5 0" />
      </svg>
    ),
  },
  {
    href: "/admin/cadeaux",
    label: "Cadeaux Premium",
    icon: (
      <svg className={styles.pictogram} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 11.5h16V20H4zM3 7.5h18v4H3zM12 7.5V20M12 7.5C9 7.5 7 6 7.5 4.5S11 4 12 7.5c1-3.5 4-4.5 4.5-3S15 7.5 12 7.5" />
      </svg>
    ),
  },
  { href: "/admin/partenaires", label: "Partenaires", icon: <span className={styles.pictogram} aria-hidden="true">%</span> },
  { href: "/admin/ventes", label: "Ventes", icon: <span className={styles.pictogram} aria-hidden="true">€</span> },
  { href: "/admin", label: "Recherche support", icon: <AdminPictogram name="support" /> },
  { href: "/admin/securite", label: "Sécurité", icon: <AdminPictogram name="security" /> },
  { href: "/admin/atelier", label: "Atelier", icon: <AdminPictogram name="atelier" /> },
  {
    href: "/admin/sante",
    label: "Santé de HERITAGE",
    icon: (
      <svg className={styles.pictogram} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 12.5h4l3-7 4 13 3-6h4" />
      </svg>
    ),
  },
  { href: "/admin/notifications", label: "Notifications", icon: <BellPictogram className={styles.pictogram} /> },
] as const;

export function AdminShell({
  current, title, children,
}: {
  current: (typeof links)[number]["href"];
  title: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.page} lang="fr">
      <a className={styles.skipLink} href="#contenu-administratif">Aller au contenu</a>
      <aside className={styles.sidebar}>
        <p className={styles.wordmark}>HERITAGE HOMMAGE</p>
        <nav className={styles.navigation} aria-label="Navigation administrative">
          {links.map(({ href, label, icon }) => href === "/admin/ventes" ? (
            <a key={href} href={href} aria-current={current === href ? "page" : undefined}>{icon}<span>{label}</span></a>
          ) : (
            <Link key={href} href={href} aria-current={current === href ? "page" : undefined} prefetch={false}>
              {icon}
              <span>{label}</span>
              <LinkPending />
            </Link>
          ))}
        </nav>
      </aside>
      <main className={styles.content} id="contenu-administratif" tabIndex={-1}>
        <header className={styles.heading}>
          <h1>{title}</h1>
          <Suspense fallback={<NotificationBellLoading />}>
            <NotificationBell />
          </Suspense>
        </header>
        {children}
      </main>
    </div>
  );
}
