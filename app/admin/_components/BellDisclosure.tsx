"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** A native disclosure, which also closes on Escape, on a click elsewhere and once a link is followed. */
export function BellDisclosure({ className, summary, children }: { className: string; summary: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const close = () => { if (ref.current) ref.current.open = false; };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !ref.current?.open) return;
      const inside = ref.current.contains(document.activeElement);
      close();
      if (inside) ref.current.querySelector("summary")?.focus();
    };
    const onClick = (event: MouseEvent) => {
      const target = event.target as Element;
      if (!ref.current?.contains(target) || target.closest("a")) close();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("click", onClick);
    };
  }, []);

  return <details ref={ref} className={className}>{summary}{children}</details>;
}
