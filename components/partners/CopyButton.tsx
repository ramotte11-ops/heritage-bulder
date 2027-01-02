"use client";

import { useEffect, useRef, useState } from "react";

/** Copie une valeur ; l'état est annoncé, et la valeur reste sélectionnable si la copie est refusée. */
export function CopyButton({ value, label, className }: { value: string; label: string; className?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("failed");
    }
    timer.current = setTimeout(() => setState("idle"), 4000);
  }
  return (
    <button type="button" className={className} onClick={() => void copy()} aria-label={label} data-copied={state === "copied" || undefined}>
      <span aria-live="polite">{state === "copied" ? "Copié" : state === "failed" ? "Copiez à la main" : "Copier"}</span>
    </button>
  );
}
