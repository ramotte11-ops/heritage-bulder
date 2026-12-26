import { DECOR_FINGERPRINTS } from "@/config/decor-fingerprints";
import type { LocalQualification } from "./artistic-qualification";

/**
 * UX-H — read only by `next dev` with `HERITAGE_LOCAL_UNIVERSES=1` (see
 * ./artistic-qualification.ts). It opens every identity that renders, pilots
 * included, on this workstation only.
 *
 * An identity without a composition borrows the universal Hero and thumbnail
 * of its collection, as a placeholder: nothing here is a cultural creation.
 */
const CARDS = {
  intemporel: { avif: DECOR_FINGERPRINTS.collectionCardIntemporelAvif.src, fallback: DECOR_FINGERPRINTS.collectionCardIntemporel.src },
  epure: { avif: DECOR_FINGERPRINTS.collectionCardEpureAvif.src, fallback: DECOR_FINGERPRINTS.collectionCardEpure.src },
} as const;

export const LOCAL_QUALIFICATION: LocalQualification | null = {
  standIn: (collection) => ({
    stage: "pilot",
    heroComposition: null,
    thumbnail: { ...CARDS[collection], width: 941, height: 420 },
  }),
};
