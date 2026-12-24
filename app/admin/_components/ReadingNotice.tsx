import styles from "../accueil/dashboard.module.css";

/** A read that gave nothing: absent source or failure, never worded as a zero. */
export function ReadingNotice({ status }: { status: "unavailable" | "error" }) {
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
