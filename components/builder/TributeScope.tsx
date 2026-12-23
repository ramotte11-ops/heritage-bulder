import type { ReactNode } from "react";

/**
 * UX-D1 — a tribute rendered inside the Builder. The workshop has its own
 * graphic identity (`styles/tokens/builder.css`); the tribute keeps exactly
 * the values its public page reads (`styles/tokens/semantic.css`). Every
 * Master shown in a Builder screen goes through here.
 */
export function TributeScope({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div data-heritage-tribute="" className={className}>
      {children}
    </div>
  );
}
