import styles from "./waiting.module.css";

/** UX-D2 — the silhouette of what is about to arrive. Its caller gives it
 * the content's own dimensions (`className`), so that nothing moves when
 * the content takes its place. Decorative. */
export function Skeleton({ className = "" }: { className?: string }) {
  return <span className={`${styles.skeleton} ${className}`} aria-hidden="true" data-skeleton="" />;
}
