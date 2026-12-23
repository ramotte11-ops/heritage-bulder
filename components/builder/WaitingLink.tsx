"use client";

import { useEffect, useState, type AnchorHTMLAttributes, type ReactNode } from "react";
import { PendingActionLabel } from "./PendingActionLabel";

/**
 * UX-D2 — a plain link that leaves the page: it answers at once, and keeps
 * « Un instant… » until the browser has the next page. Still a real link:
 * a new tab, a modified click or a prevented one changes nothing here, a
 * second click simply asks again, and coming Back finds its own words.
 */
export function WaitingLink({
  pendingLabel,
  children,
  onClick,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { pendingLabel: ReactNode; children: ReactNode }) {
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const back = () => setLeaving(false);
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);

  return (
    <a
      {...props}
      aria-busy={leaving || undefined}
      onClick={(event) => {
        onClick?.(event);
        const elsewhere = event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
        if (!event.defaultPrevented && !elsewhere) setLeaving(true);
      }}
    >
      <PendingActionLabel pending={leaving} pendingLabel={pendingLabel}>
        {children}
      </PendingActionLabel>
    </a>
  );
}
