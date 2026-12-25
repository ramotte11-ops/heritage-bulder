"use client";

import styles from "./accueil/page.module.css";

/** Neutral on purpose: it can be shown before anybody is recognised. */
export default function AdminError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className={styles.failure} lang="fr">
      <h1>Cette page est momentanément indisponible.</h1>
      <p>Rien n’a été modifié par cet affichage. Réessayez dans quelques instants.</p>
      <button type="button" onClick={retry}>Réessayer</button>
    </main>
  );
}
