"use client";

import { useLinkStatus } from "next/link";
import styles from "../accueil/page.module.css";

/**
 * Says that the page asked for is on its way. No `loading.tsx` in this area on
 * purpose: it would answer 200 before the gate can answer 404.
 */
export function LinkPending() {
  const { pending } = useLinkStatus();
  return <span className={styles.linkPending} data-pending={pending || undefined} aria-hidden="true" />;
}
