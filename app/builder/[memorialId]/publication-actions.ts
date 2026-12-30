"use server";

import { after } from "next/server";
import { confirmPublicationByMail } from "@/lib/mail/family-mail-runtime";
import { publishFromPreviewForCurrentOwner } from "@/lib/memorial/server-publication";
import { publicationOutcomeOf } from "@/lib/memorial/publish-from-preview";
import type { PublishFromPreviewOutcome } from "@/lib/memorial/publication-preview-types";
import { republishForCurrentOwner } from "@/lib/memorial/server-republication";

/**
 * QG 008 Lot 3 — the confirmation of « Publier », from the private
 * Preview of the authenticated Builder only.
 *
 * It takes NO identity, NO content and NO access level from the browser:
 * only the memorial id, plus the revision, fingerprint and gallery choice
 * the Preview returned — all of which the server re-checks against the
 * stored draft (lib/memorial/publish-from-preview.ts). It answers a plain
 * outcome for the screen, never a technical message.
 */

const MAX_SELECTION = 64;

function isGallerySelection(value: unknown): value is string[] | undefined {
  return (
    value === undefined ||
    (Array.isArray(value) && value.length <= MAX_SELECTION && value.every((id) => typeof id === "string" && id.length <= 64))
  );
}

export async function publishFromPreviewAction(
  memorialId: string,
  expectedRevision: number,
  expectedDigest: string,
  gallerySelection?: string[],
  operation?: "republish",
): Promise<PublishFromPreviewOutcome> {
  if (
    typeof memorialId !== "string" ||
    !Number.isSafeInteger(expectedRevision) ||
    expectedRevision < 0 ||
    typeof expectedDigest !== "string" ||
    !/^[0-9a-f]{64}$/.test(expectedDigest) ||
    !isGallerySelection(gallerySelection) ||
    (operation !== undefined && operation !== "republish")
  ) {
    return "failed";
  }
  try {
    if (operation === "republish") {
      return await republishForCurrentOwner(memorialId, expectedRevision, expectedDigest, gallerySelection);
    }
    const outcome = publicationOutcomeOf(await publishFromPreviewForCurrentOwner(memorialId, expectedRevision, expectedDigest, gallerySelection));
    if (outcome === "published") confirmLater(memorialId);
    return outcome;
  } catch {
    return "failed";
  }
}

/** 09-Q — after the answer, never instead of it: the publication stands whatever becomes of the mail. */
function confirmLater(memorialId: string) {
  try {
    after(() => confirmPublicationByMail(memorialId));
  } catch {
    console.error("Publication mail left to the scheduled pass");
  }
}
