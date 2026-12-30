"use client";

import { useCallback, useEffect, useEffectEvent, useState } from "react";
import type { PreviewPublication } from "@/lib/memorial/publication-preview-types";

/** A request whose answer was lost may still be running on the server: three reads, seconds apart. */
const READS_WHEN_UNANSWERED = 3;
const BETWEEN_READS_MS = 3000;

type Doubt = { operation?: "republish"; left: number; wait: number; state: "checking" | "unread" | "failed" };

/**
 * 09-Q — « Nous vérifions la publication ». When publishing failed, or its
 * answer never came, the Preview is read again: only the database says whether
 * the tribute is published. Unreadable (no network), it is read again when the
 * family asks or when the connection comes back — never declared a failure.
 */
export function usePublicationDoubt(publication: PreviewPublication, reload: (gallerySelection?: string[]) => Promise<boolean>) {
  const [doubt, setDoubt] = useState<Doubt | null>(null);
  const settled =
    doubt === null || publication.readiness !== "published" ? null
    : doubt.operation === undefined ? ("already_published" as const)
    : publication.republication === "unchanged" ? ("republished" as const)
    : null;

  const read = useEffectEvent(async () => {
    const readable = await Promise.resolve(reload(publication.gallery.selection && [...publication.gallery.selection])).catch(() => false);
    setDoubt((current) => {
      if (current === null || current.state !== "checking") return current;
      if (!readable) return { ...current, state: "unread" };
      return current.left > 1 ? { ...current, left: current.left - 1, wait: BETWEEN_READS_MS } : { ...current, left: 0, state: "failed" };
    });
  });

  const checking = doubt?.state === "checking" && settled === null;
  const { left, wait } = doubt ?? { left: 0, wait: 0 };
  useEffect(() => {
    if (!checking) return;
    const timer = setTimeout(() => void read(), wait);
    return () => clearTimeout(timer);
  }, [checking, left, wait]);

  const check = useCallback(() => setDoubt((current) => current && { ...current, left: READS_WHEN_UNANSWERED, wait: 0, state: "checking" }), []);
  const unread = doubt?.state === "unread";
  useEffect(() => {
    if (!unread) return;
    window.addEventListener("online", check);
    return () => window.removeEventListener("online", check);
  }, [unread, check]);

  return {
    /** What the database has confirmed since; `null` until then. */
    settled,
    state: settled === null ? (doubt?.state ?? null) : null,
    operation: doubt?.operation,
    raise: useCallback((operation: "republish" | undefined, unanswered: boolean) => {
      setDoubt({ operation, left: unanswered ? READS_WHEN_UNANSWERED : 1, wait: 0, state: "checking" });
    }, []),
    check,
    clear: useCallback(() => setDoubt(null), []),
  };
}
