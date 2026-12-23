import styles from "./waiting.module.css";

/**
 * UX-D2 — three champagne dots: an action or a save in flight. Decorative;
 * the caller writes (and announces) what is being waited for. Shown only
 * where the space asks for them (`--heritage-wait-dots`, `styles/tokens`).
 */
export function WaitingDots() {
  return (
    <span className={styles.dots} aria-hidden="true" data-waiting-dots="">
      <span className={styles.dot} />
      <span className={styles.dot} />
      <span className={styles.dot} />
    </span>
  );
}
