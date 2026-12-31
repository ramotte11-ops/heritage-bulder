import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import type { CompleteOfferPrice } from "@/lib/memorial/publication-preview-types";
import type { PresentedPartner } from "@/lib/commerce/family/family-commerce-types";
import { partnersEnabled } from "./config";
import { discountedTotal } from "./offer";
import type { PartnerOffer } from "./partner-repository";
import { readReferral, REFERRAL_COOKIE } from "./referral-cookie";
import { partnerRepositoryRuntime } from "@/lib/partners/runtime";

/**
 * SERVER ONLY. INFLUENCE-01 — la remise partenaire d'une famille, pour CET
 * hommage. `ownerId` et `memorialId` sont résolus par le serveur.
 *
 * Aucune de ces fonctions ne lève d'erreur : une panne du programme de
 * partenariats laisse l'hommage complet proposé à son tarif normal.
 */
async function followedLink(): Promise<ReturnType<typeof readReferral>> {
  try {
    return readReferral((await cookies()).get(REFERRAL_COOKIE)?.value);
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

function report(step: string, error: unknown): null {
  unstable_rethrow(error);
  console.error("Partner offer unavailable:", step, error instanceof Error ? error.name : "unknown");
  return null;
}

/** Rattache le code du lien suivi à un hommage enregistré. Un code déjà confirmé par la famille l'emporte. */
export async function keepLinkedPartner(ownerId: string, memorialId: string): Promise<void> {
  if (!partnersEnabled()) return;
  try {
    const link = await followedLink();
    if (link !== null) await partnerRepositoryRuntime()?.keepCode(ownerId, memorialId, link.code, "link", link.until);
  } catch (error) {
    report("keep", error);
  }
}

export async function familyPartnerOffer(ownerId: string, memorialId: string): Promise<PartnerOffer | null> {
  if (!partnersEnabled()) return null;
  try {
    await keepLinkedPartner(ownerId, memorialId);
    const read = await partnerRepositoryRuntime()?.offer(ownerId, memorialId);
    return read?.outcome === "offer" ? read : null;
  } catch (error) {
    return report("read", error);
  }
}

/** Le même calcul partout : ce que l'écran montre est ce que le départ présente au serveur. */
export function partnerPriceOf(offer: PartnerOffer | null, amountMinor: number): NonNullable<CompleteOfferPrice["partner"]> | null {
  return offer === null ? null : {
    code: offer.code,
    displayName: offer.display_name,
    discountBasisPoints: offer.discount_basis_points,
    totalMinor: discountedTotal(amountMinor, offer.discount_basis_points),
  };
}

export const presentedPartnerOf: (offer: PartnerOffer | null, amountMinor: number) => PresentedPartner | null = partnerPriceOf;

/** Code saisi et confirmé par la famille : il l'emporte sur un lien. */
export async function confirmPartnerCode(ownerId: string, memorialId: string, code: string): Promise<PartnerOffer | "unavailable" | null> {
  try {
    const repository = partnerRepositoryRuntime();
    if (repository === null) return null;
    const kept = await repository.keepCode(ownerId, memorialId, code, "code");
    if (kept.outcome === "unavailable") return "unavailable";
    if (kept.outcome === "refused") return null;
    const read = await repository.offer(ownerId, memorialId);
    return read.outcome === "offer" ? read : "unavailable";
  } catch (error) {
    return report("confirm", error);
  }
}

/** « Retirer » : le code retenu ET celui du lien, sinon il reviendrait à l'affichage suivant. */
export async function removePartnerCode(ownerId: string, memorialId: string): Promise<boolean> {
  try {
    const repository = partnerRepositoryRuntime();
    if (repository === null) return false;
    await repository.forgetCode(ownerId, memorialId);
    (await cookies()).delete(REFERRAL_COOKIE);
    return true;
  } catch (error) {
    report("remove", error);
    return false;
  }
}
