import { MEDIA_BUCKET } from "@/config/media";
import {
  readCommerceCheckoutConfig, readCommercePricingConfig, readCommerceReconcileConfig, readCommerceWebhookConfig,
} from "@/lib/commerce/stripe/config";
import { PaymentProviderError, type PaymentProvider } from "@/lib/commerce/stripe/provider";
import { createStripeProvider } from "@/lib/commerce/stripe/stripe-provider";
import { createMuxApi, MuxApiError, type FetchLike } from "@/lib/memorial/video/hosting/mux-api";
import { readMuxHostingConfig } from "@/lib/memorial/video/hosting/mux-config";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import type { Finding } from "./services-health";

/**
 * SERVER ONLY. Mission 12-C.3 — one bounded, read-only observation per
 * service, with the clients and credentials HERITAGE already has. Nothing
 * is created, paid, sent or deleted, and no answer's content is kept.
 */
type Env = Readonly<Record<string, string | undefined>>;

const ATTEMPT_TIMEOUT_MS = 3_500;
const SLOW_MS = 2_500;

/** Project B. No other hosted project may ever be queried from here. */
const OFFICIAL_SUPABASE_HOST = "nudqzbdfnjzlnyffllgs.supabase.co";

export function isOfficialSupabase(env: Env = process.env): boolean {
  try {
    const { hostname } = new URL(env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    return hostname === OFFICIAL_SUPABASE_HOST || (env.NODE_ENV !== "production" && hostname === "127.0.0.1");
  } catch {
    return false;
  }
}

/** What one attempt established. `silent`: no usable answer, worth a second try. */
type Attempt = { result: "silent" } | { result: "answered"; finding: Finding };

const silent: Attempt = { result: "silent" };
const answered = (status: Finding["status"], explanation: string, more: Pick<Finding, "chosen" | "certain"> = {}): Attempt =>
  ({ result: "answered", finding: { status, explanation, ...more } });

async function bounded(attempt: (signal: AbortSignal) => Promise<Attempt>, timeoutMs: number): Promise<Attempt> {
  const signal = AbortSignal.timeout(timeoutMs);
  // Some clients take no signal: the race bounds them all.
  const timeout = new Promise<Attempt>((resolve) => signal.addEventListener("abort", () => resolve(silent), { once: true }));
  return Promise.race([attempt(signal).catch(() => silent), timeout]);
}

/** Two attempts at most: a single lost packet is not an incident, two silences are. */
export async function observe(
  attempt: (signal: AbortSignal) => Promise<Attempt>, incident: string, timeoutMs = ATTEMPT_TIMEOUT_MS,
): Promise<Finding> {
  const startedAt = performance.now();
  const first = await bounded(attempt, timeoutMs);
  const elapsed = performance.now() - startedAt;
  const last = first.result === "silent" ? await bounded(attempt, timeoutMs) : first;
  if (last.result === "silent") return { status: "red", explanation: incident };

  const { finding } = last;
  if (finding.status !== "green") return finding;
  if (first.result === "silent") {
    return { status: "orange", explanation: "Le service fonctionne, mais n’a répondu qu’à la seconde tentative." };
  }
  if (elapsed > SLOW_MS) return { status: "orange", explanation: "Le service fonctionne, mais sa réponse est anormalement lente." };
  return finding;
}

export async function probeSite(env: Env = process.env, doFetch: FetchLike = fetch): Promise<Finding> {
  let origin: string;
  try {
    const url = new URL(env.NEXT_PUBLIC_SITE_URL ?? "");
    if (url.protocol !== "https:" && url.hostname !== "localhost") throw new Error("unsupported");
    origin = url.origin;
  } catch {
    return { status: "grey", explanation: "L’adresse publique du site n’est pas connue de l’administration : aucun contrôle n’a été possible." };
  }

  return observe(async (signal) => {
    const [home, builder] = await Promise.all(["/", "/creer"].map(async (path) => {
      const response = await doFetch(`${origin}${path}`, { signal, cache: "no-store", redirect: "manual" });
      const page = response.headers.get("content-type")?.startsWith("text/html") ?? false;
      await response.body?.cancel();
      // "/" may lead to the family space (app/page.tsx): that answer is the home page working, and nothing else is.
      const entry = path === "/" && [307, 308].includes(response.status) && response.headers.get("location");
      const leads = entry ? new URL(entry, origin).href === `${origin}/owner` : false;
      return { status: response.status, ok: leads || (response.status === 200 && page) };
    }));
    if (home.ok && builder.ok) return answered("green", "Le site public et la page de création d’un hommage s’affichent normalement.");
    if ([home, builder].some(({ status }) => status === 401)) {
      return answered("orange", "Le site répond, mais son accès est protégé : le public ne peut pas le consulter.");
    }
    if ([home, builder].every(({ status }) => status >= 500)) return silent;
    if (home.ok) return answered("red", "Le site public s’affiche, mais la page de création d’un hommage ne s’ouvre pas.");
    if (builder.ok) return answered("red", "La page de création d’un hommage s’affiche, mais l’accueil du site ne s’ouvre pas.");
    return answered("red", "Le site public et la page de création d’un hommage ne s’ouvrent pas normalement.");
  }, "Le site public ne répond pas normalement, après deux tentatives.");
}

export function probeDatabase(): Promise<Finding> {
  return observe(async (signal) => {
    const { error } = await createServiceRoleSupabaseClient().from("memorials").select("id").limit(1).abortSignal(signal);
    return error ? silent : answered("green", "La base de données répond et les hommages sont lisibles.");
  }, "La base de données ne répond pas normalement, après deux tentatives. Les familles peuvent être bloquées.");
}

export function probeMedia(): Promise<Finding> {
  return observe(async () => {
    const { data, error } = await createServiceRoleSupabaseClient().storage.getBucket(MEDIA_BUCKET);
    if (error || !data) return silent;
    return data.public
      ? answered("red", "L’espace des photos répond, mais il est devenu public : les photos des familles ne sont plus protégées.", { certain: true })
      : answered("green", "L’espace des photos répond et reste privé.");
  }, "L’espace des photos ne répond pas normalement, après deux tentatives.");
}

const NOT_ENABLED = "n’est pas activé dans cette version de HERITAGE : son état n’est pas contrôlé.";
const INCOMPLETE = "est activé, mais sa configuration est incomplète : il ne peut pas fonctionner.";
const REFUSED = "répond, mais refuse l’accès de HERITAGE.";
const BUSY = "répond, mais limite temporairement les demandes de HERITAGE.";

export async function probeVideo(env: Env = process.env, doFetch: FetchLike = fetch): Promise<Finding> {
  const read = readMuxHostingConfig(env);
  if (read.status === "disabled") return { status: "grey", chosen: true, explanation: `Le service vidéo ${NOT_ENABLED}` };
  if (read.status === "incomplete") return { status: "red", explanation: `Le service vidéo ${INCOMPLETE}` };
  const { apiTokenId: tokenId, apiTokenSecret: tokenSecret } = read.config;

  return observe(async (signal) => {
    try {
      const mux = createMuxApi({ tokenId, tokenSecret, fetch: (input, init) => doFetch(input, { ...init, signal, cache: "no-store" }) });
      await mux.listAssets({ page: 1, limit: 1 });
      return answered("green", "Le service vidéo répond et reconnaît HERITAGE.");
    } catch (error) {
      const status = error instanceof MuxApiError ? error.httpStatus : null;
      if (status === 429) return answered("orange", `Le service vidéo ${BUSY}`);
      if (status === 401 || status === 403) return answered("red", `Le service vidéo ${REFUSED}`);
      return silent;
    }
  }, "Le service vidéo ne répond pas normalement, après deux tentatives.");
}

type PaymentReads = Pick<PaymentProvider, "retrievePrice" | "listCheckoutSessions">;

export async function probePayment(
  env: Env = process.env,
  provider: (apiKey: string) => PaymentReads = (apiKey) => createStripeProvider({ apiKey, requestTimeoutMs: () => ATTEMPT_TIMEOUT_MS }),
): Promise<Finding> {
  const checkout = readCommerceCheckoutConfig(env);
  const pricing = readCommercePricingConfig(env);
  const webhook = readCommerceWebhookConfig(env);
  const all = [checkout, pricing, webhook, readCommerceReconcileConfig(env)];
  if (all.some(({ status }) => status === "incomplete")) return { status: "red", explanation: `Le service de paiement ${INCOMPLETE}` };
  const base = all.find((read) => read.status === "configured");
  if (!base) return { status: "grey", chosen: true, explanation: `Le service de paiement ${NOT_ENABLED}` };
  const priced = checkout.status === "configured" ? checkout : pricing.status === "configured" ? pricing : null;

  return observe(async () => {
    try {
      const stripe = provider(base.config.restrictedKey);
      if (priced) {
        const price = await stripe.retrievePrice({ lookupKey: priced.config.pointerLookupKey });
        if (!price.active || !price.productActive) return answered("orange", "Le service de paiement répond, mais l’offre Premium n’y est pas active.");
      } else {
        const now = Math.floor(Date.now() / 1000);
        await stripe.listCheckoutSessions({ createdGte: now - 60, createdLte: now, limit: 1 });
      }
    } catch (error) {
      if (!(error instanceof PaymentProviderError)) return silent;
      if (error.code === "rate_limited") return answered("orange", `Le service de paiement ${BUSY}`);
      if (error.code === "authentication" || error.code === "permission") return answered("red", `Le service de paiement ${REFUSED}`);
      if (error.code === "price_not_found" || error.code === "price_ambiguous") {
        return answered("orange", "Le service de paiement répond, mais le tarif de l’offre Premium n’y est pas clairement désigné.");
      }
      return silent;
    }
    if (base.config.environment === "test") {
      return answered("orange", "Le service de paiement répond, mais HERITAGE est relié à son mode de test : aucun paiement réel n’est possible.", { chosen: true });
    }
    if (checkout.status !== "configured") return answered("orange", "Le service de paiement répond, mais les achats sont fermés dans HERITAGE.", { chosen: true });
    if (webhook.status !== "configured") {
      return answered("orange", "Le service de paiement répond, mais HERITAGE ne reçoit pas ses confirmations de paiement.");
    }
    return answered("green", "Le service de paiement répond et le tarif Premium est disponible.");
  }, "Le service de paiement ne répond pas normalement, après deux tentatives.");
}
