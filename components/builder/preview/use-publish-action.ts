"use client";

import { useContext } from "react";
import type { TranslationKey } from "@/lib/i18n/keys";
import { useJourney } from "../journey/journey-context";
import { PreviewEntryContext } from "./BuilderPreviewHost";

export type PublishAction = { label: TranslationKey; changes: boolean } & (
  | { kind: "publish"; start: () => void; busy: boolean; pending: boolean }
  | { kind: "signIn"; href: string }
);

/**
 * UX-F — « Publier » outside the Preview (end of the path, return welcome).
 *
 * `null` where there is nothing to publish: a published tribute without
 * changes, an archived one, a Preview not available yet. It is only a
 * shorter way to the Preview's own publication: what can really be
 * published, and why not, stays the server's answer.
 */
export function usePublishAction(): PublishAction | null {
  const entry = useContext(PreviewEntryContext);
  const stage = useJourney()?.snapshot.stage ?? null;
  if (entry === null || entry.publication === undefined || entry.publishedNow === true) return null;
  if (stage === null || stage === "published") return null;
  if ("signInHref" in entry.publication) {
    const { signInHref, signedIn } = entry.publication;
    return { kind: "signIn", label: signedIn ? "publish.saveToPublish" : "publish.signInToPublish", changes: false, href: signInHref };
  }
  const changes = stage === "publishedWithChanges";
  return {
    kind: "publish",
    label: changes ? "republish.cta" : "publish.inviteCta",
    changes,
    start: entry.publication.start,
    busy: entry.busy,
    pending: entry.busy && entry.opening === "publish",
  };
}
