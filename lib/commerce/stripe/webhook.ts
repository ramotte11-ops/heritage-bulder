import Stripe from "stripe";
import { CommerceRepositoryError, type CommerceRepository } from "./commerce-repository";
import type { CommerceEnvironment } from "./normalize";
import type { PaymentSync } from "./payment-sync";

/**
 * SERVER ONLY. 10-C.1-B (B3) — réception des notifications Stripe.
 *
 *  1. Signature vérifiée sur le CORPS BRUT, par la bibliothèque officielle
 *     (`Stripe.webhooks.constructEvent`, schéma v1, HMAC-SHA256), AVANT toute
 *     lecture. Tolérance : 300 s dans les DEUX sens (la bibliothèque ne
 *     borne que le passé ; un horodatage futur au-delà est refusé ici).
 *  2. Rotation : le secret courant, puis l'ancien s'il est configuré
 *     (Stripe garde l'ancien jusqu'à 7 jours après un « roll »).
 *  3. `livemode` égal à l'environnement, sinon refus sans écriture.
 *  4. Journal durable AVANT traitement (`record_stripe_event_v1`) : seuls
 *     l'identifiant, le type, l'objet visé et les dates sont conservés —
 *     jamais le corps, jamais de donnée personnelle.
 *  5. Revendication avec bail (`claim_stripe_event_v1`), traitement par le
 *     chemin UNIQUE (payment-sync.ts : relecture chez Stripe), clôture
 *     (`finish_stripe_event_v1`). Doublon déjà traité : 200 sans effet.
 *
 * Réponses : 200 quand l'événement est durablement journalisé ET traité
 * (ou ignoré, ou déjà traité, ou détenu par un autre exécutant) ; 500 quand
 * il est journalisé mais pas encore traité définitivement (différé,
 * réessayable) ou que la base est indisponible — Stripe le renverra, la
 * reprise aussi ; 400 / 401 / 413 sans détail. Rien n'est jamais renvoyé ni
 * journalisé du corps, des en-têtes ou des secrets.
 */

export const WEBHOOK_TOLERANCE_SECONDS = 300;
export const WEBHOOK_MAX_BODY_BYTES = 512 * 1024;
const LEASE_SECONDS = 120;

export type SignatureCheck = { ok: true; event: Stripe.Event } | { ok: false; reason: "missing" | "malformed" | "stale" | "mismatch" };

export function verifyStripeSignature(input: { rawBody: string; header: string | null; secrets: readonly string[]; nowMs: number }): SignatureCheck {
  if (input.header === null || input.header === "") return { ok: false, reason: "missing" };
  // Le SDK retient le dernier t=. Refuser les doublons garantit que
  // notre contrôle temporel porte sur l'horodatage effectivement signé.
  const timestampFields = input.header.split(",").filter((field) => /^\s*t=/.test(field));
  const timestamp = timestampFields.length === 1 ? /^t=(\d{1,12})$/.exec(timestampFields[0])?.[1] : undefined;
  if (timestamp === undefined || !/(?:^|,)\s*v1=[0-9a-f]{64}(?:,|$)/i.test(input.header)) return { ok: false, reason: "malformed" };
  if (Math.abs(Math.floor(input.nowMs / 1000) - Number(timestamp)) > WEBHOOK_TOLERANCE_SECONDS) return { ok: false, reason: "stale" };
  for (const secret of input.secrets) {
    try {
      const event = Stripe.webhooks.constructEvent(input.rawBody, input.header, secret, WEBHOOK_TOLERANCE_SECONDS, undefined, input.nowMs);
      return { ok: true, event };
    } catch {
      // Secret suivant (rotation).
    }
  }
  return { ok: false, reason: "mismatch" };
}

export interface WebhookDeps {
  environment: CommerceEnvironment;
  secrets: readonly string[];
  repository: CommerceRepository;
  sync: PaymentSync;
  nowMs: () => number;
}

export interface WebhookResponse {
  status: 200 | 400 | 401 | 413 | 500;
}

interface EventEnvelope {
  id: string;
  type: string;
  livemode: boolean;
  created: number;
  objectType: string | null;
  objectId: string | null;
}

function envelopeOf(event: Stripe.Event): EventEnvelope | null {
  const raw = event as unknown as { id?: unknown; type?: unknown; livemode?: unknown; created?: unknown; data?: { object?: { id?: unknown; object?: unknown } } };
  if (typeof raw.id !== "string" || !/^evt_[A-Za-z0-9]{1,200}$/.test(raw.id)) return null;
  if (typeof raw.type !== "string" || !/^[a-z0-9_.]{1,100}$/.test(raw.type)) return null;
  if (typeof raw.livemode !== "boolean" || typeof raw.created !== "number" || !Number.isInteger(raw.created)) return null;
  const object = raw.data?.object;
  const objectId = typeof object?.id === "string" && /^[A-Za-z0-9_]{1,255}$/.test(object.id) ? object.id : null;
  const objectType = typeof object?.object === "string" && /^[a-z_.]{1,64}$/.test(object.object) ? object.object : null;
  return { id: raw.id, type: raw.type, livemode: raw.livemode, created: raw.created, objectType, objectId };
}

export async function handleStripeWebhook(deps: WebhookDeps, rawBody: string, signatureHeader: string | null): Promise<WebhookResponse> {
  if (Buffer.byteLength(rawBody, "utf8") > WEBHOOK_MAX_BODY_BYTES) return { status: 413 };
  const check = verifyStripeSignature({ rawBody, header: signatureHeader, secrets: deps.secrets, nowMs: deps.nowMs() });
  if (!check.ok) return { status: 401 };
  const envelope = envelopeOf(check.event);
  if (envelope === null) return { status: 400 };
  if (envelope.livemode !== (deps.environment === "live")) return { status: 400 };

  try {
    const recorded = await deps.repository.recordEvent({
      eventId: envelope.id,
      eventType: envelope.type,
      objectType: envelope.objectType,
      objectId: envelope.objectId,
      stripeCreatedAt: new Date(envelope.created * 1000).toISOString(),
      livemode: envelope.livemode,
    });
    if (recorded.action !== "process") return { status: 200 };
    const claim = await deps.repository.claimEvent(envelope.id, LEASE_SECONDS);
    // Détenu par un autre exécutant (bail en cours) : journalisé, il sera conclu.
    if (claim === null) return { status: 200 };
    const outcome = await deps.sync.processEvent(claim);
    await deps.repository.finishEvent(claim.eventId, claim.claimToken, outcome.result, outcome.code);
    return { status: outcome.result === "applied" || outcome.result === "noop" || outcome.result === "ignored_type" ? 200 : 500 };
  } catch (error) {
    if (error instanceof CommerceRepositoryError && error.code !== "unavailable") return { status: 400 };
    return { status: 500 };
  }
}
