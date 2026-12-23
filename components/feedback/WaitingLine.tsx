import styles from "./waiting.module.css";

/** UX-D2 — a fine light running along a line: a preview or a page is on its
 * way. Never a measure: no value, no end. Decorative. */
export function WaitingLine({ className = "" }: { className?: string }) {
  return <span className={`${styles.line} ${className}`} aria-hidden="true" data-waiting-line="" />;
}
