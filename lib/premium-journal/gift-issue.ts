// Cadeaux Premium — émission et administration d'une clé HH1 offerte,
// protégées par le journal indépendant (même architecture que S2).
//
// Émission : l'intention immuable (`gift-intent/<demande>`) est écrite et
// relue AVANT le moteur ; celui-ci crée le droit une seule fois ; la preuve
// (`gift/<droit>`) conserve ses dates. La clé n'est remise que si cette preuve
// est relue. Une réponse perdue laisse une demande que la reprise termine :
// le cadeau existe alors sans que sa clé ait été vue, et elle se remplace.
//
// Remplacement et révocation : mêmes états `maintenance`, `rekeyed` et
// `revoked` que pour toute autre clé (admin-actions.ts).
import { adminKeyAction, advanceMaintenance, type AdminActionStatus } from "./admin-actions";
import { engineClock, load, type IssuedGift, type KeyConsumptionDeps } from "./key-consumption";
import {
  createOnce, dayIndexPath, decodeGiftIntent, encodeEntry, giftIntentPath, giftPath, giftRightId, readStrong, utcDay,
  type GiftEntry, type GiftIntent,
} from "./premium-journal";

export type GiftIssueStatus =
  /** Preuve relue. `keyHash` : l'empreinte réellement émise, à comparer avant de remettre une clé. */
  | { status: "issued"; giftId: string; keyHash: string; expiresAt: string }
  | { status: "verifying" }
  | { status: "anomaly"; reason: string };

export const sameGift = (a: GiftIntent, b: IssuedGift) => a.operationId === b.operationId && a.giftId === b.giftId &&
  a.adminUserId === b.adminUserId && a.offerId === b.offerId && a.keyHash === b.keyHash;

export const giftEntry = ({ giftId, policyVersion, at, expiresAt }: IssuedGift): GiftEntry =>
  ({ version: 1, kind: "gift", giftId, policyVersion, at, expiresAt });

/** Mène une demande journalisée à son terme : moteur (idempotent), puis preuve. */
export async function completeGift(deps: KeyConsumptionDeps, intent: GiftIntent): Promise<GiftIssueStatus> {
  try {
    const issued = await deps.engine.issueGift(intent, null, engineClock);
    if (issued === "conflict" || !sameGift(intent, issued)) return { status: "anomaly", reason: "gift issued with other values" };
    const written = await createOnce(deps.store, giftPath(intent.giftId), encodeEntry(giftEntry(issued)));
    if (written === "unresolved") return { status: "verifying" };
    if (written === "occupied") return { status: "anomaly", reason: "gift journaled with other values" };
    return { status: "issued", giftId: issued.giftId, keyHash: issued.keyHash, expiresAt: issued.expiresAt };
  } catch {
    return { status: "verifying" };
  }
}

export type GiftRequest = Pick<GiftIntent, "operationId" | "adminUserId" | "offerId" | "keyHash">;

/** Une demande renvoyée termine la première : elle n'émet jamais une seconde clé. */
export async function issueGift(deps: KeyConsumptionDeps, request: GiftRequest): Promise<GiftIssueStatus> {
  const giftId = giftRightId(request.operationId);
  const path = giftIntentPath(request.operationId);
  const requestedAt = deps.now().toISOString();
  const intent = decodeGiftIntent(encodeEntry({ version: 1, kind: "gift-intent", ...request, giftId, requestedAt }));
  try {
    // Base injoignable ou migration absente : lève ici, avant toute écriture.
    await deps.engine.readGift(giftId);
    if (await readStrong(deps.store, path) === null) {
      const index = await createOnce(deps.store, dayIndexPath(utcDay(requestedAt), "gift", giftId), path);
      if (index === "unresolved" || await createOnce(deps.store, path, encodeEntry(intent)) === "unresolved") return { status: "verifying" };
    }
    const stored = decodeGiftIntent((await readStrong(deps.store, path))!.data);
    if (stored.adminUserId !== intent.adminUserId || stored.offerId !== intent.offerId) {
      return { status: "anomaly", reason: "gift requested with other values" };
    }
    return completeGift(deps, stored);
  } catch {
    return { status: "verifying" };
  }
}

/** Remplace la clé d'un cadeau (`nextKeyHash`) ou le révoque (null). Une action interrompue est d'abord terminée. */
export async function changeGift(deps: KeyConsumptionDeps, request: { giftId: string; adminOp: string; adminUserId: string;
  nextKeyHash: string | null }): Promise<AdminActionStatus> {
  const { giftId, adminOp, adminUserId, nextKeyHash } = request;
  try {
    if (await deps.engine.readGift(giftId) === null) return { status: "refused", reason: "not_found" };
    const loaded = await load(deps.store, giftId);
    if (loaded === "unresolved") return { status: "verifying" };
    if (loaded?.claim.state === "maintenance") {
      const pending = await advanceMaintenance(deps, loaded);
      if (pending.status === "verifying" || pending.status === "anomaly") return pending;
    }
    const state = await deps.engine.readEntitlement(giftId);
    if (nextKeyHash === null && state?.status === "revoked") return { status: "applied" };
    if (state?.status !== "available") return { status: "refused", reason: "not_available" };
    return await adminKeyAction(deps, nextKeyHash === null
      ? { entitlementId: giftId, adminOp, adminUserId, expectedKeyHash: null, change: { action: "revoke" } }
      : { entitlementId: giftId, adminOp, adminUserId, expectedKeyHash: state.activationKeyHash, change: { action: "replace", nextKeyHash } });
  } catch {
    return { status: "verifying" };
  }
}
