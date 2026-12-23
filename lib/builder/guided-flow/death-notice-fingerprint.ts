import type { MemorialContent } from "@/types/memorial";
import { readDeathNotice } from "@/lib/memorial/death-notice";
import { readHero } from "@/lib/memorial/hero";

// Apart from death-notice-step.ts, which imports hero-step.ts, so that the
// progress computed in hero-step.ts can read it too.

/** A small, deterministic, non-cryptographic string hash (FNV-1a,
 * 32-bit) — an equality fingerprint, not a security boundary. Returns a
 * fixed-width lowercase hex string. Exported so A09's confirmation
 * (traditions-step.ts, Chef 03 / O03) reuses this exact, proven
 * mechanism rather than a second hash. */
export function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * The exact fingerprint `commitA03` stores and `isA03Complete` compares
 * against — see this section's own docstring for the closed field list
 * and why a hash, not the raw content, is stored. Exported so a caller
 * that needs to construct an already-verified A03 fixture (this module's
 * own tests, app/builder/[memorialId]/page.test.tsx) can compute the exact
 * same value rather than guessing or duplicating this logic.
 */
export function deathNoticePreviewFingerprint(content: MemorialContent): string {
  const hero = readHero(content);
  const deathNotice = readDeathNotice(content);
  const payload = JSON.stringify({
    displayName: hero.displayName,
    birth: hero.birth,
    death: hero.death,
    announcementText: deathNotice.announcementText,
    precisions: {
      generalLocation: deathNotice.precisions.generalLocation,
      familyMessage: deathNotice.precisions.familyMessage,
      thought: deathNotice.precisions.thought,
      quote: deathNotice.precisions.quote,
      other: deathNotice.precisions.other,
    },
  });
  return fnv1aHash(payload);
}
