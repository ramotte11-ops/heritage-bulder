import type { ReactNode } from "react";
import { WaitingDots } from "@/components/feedback/WaitingDots";
import styles from "./PendingActionLabel.module.css";

interface PendingActionLabelProps {
  pending: boolean;
  pendingLabel: ReactNode;
  children: ReactNode;
}

/**
 * Small, shared feedback for a Builder command that is genuinely in
 * flight. The visible label changes on the activated control itself and
 * the polite status announces the same change to assistive technology.
 * UX-D2 — in the Builder, three champagne dots; the other spaces keep the
 * original wheel (`--heritage-wait-*`, `styles/tokens`). Both decorative,
 * both still in reduced-motion mode.
 *
 * L7-B — both states are elements, never bare text: React then only ever
 * adds or removes nodes it owns, even if a translator or an extension has
 * rewritten the text inside them.
 */
export function PendingActionLabel({ pending, pendingLabel, children }: PendingActionLabelProps) {
  if (!pending) return <span className={styles.idle}>{children}</span>;

  return (
    <span className={styles.content} role="status" aria-live="polite">
      <span className={styles.spinner} aria-hidden="true" />
      <WaitingDots />
      <span>{pendingLabel}</span>
    </span>
  );
}
