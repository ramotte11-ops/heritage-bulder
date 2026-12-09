import Stripe from "stripe";

/**
 * 10-C.2-R2 — SUPPORT DE TEST uniquement (aucun import applicatif).
 *
 * Serveur Stripe SIMULÉ à la frontière `fetch` : le VRAI adaptateur
 * (stripe-provider.ts) et le VRAI SDK épinglé (stripe 23.2.0) émettent leurs
 * requêtes HTTP réelles (méthode, chemin, paramètres, en-têtes) vers cette
 * fonction ; aucun socket n'est ouvert. Chaque émission est journalisée avec
 * l'état de l'autorisation à son départ, pour prouver ce qui a été
 * réellement envoyé, et dans quel ordre.
 *
 * Seules les routes des prix sont servies (celles de la gestion du tarif) ;
 * toute autre route échoue bruyamment.
 */

export interface SimPrice {
  id: string;
  product: string;
  active: boolean;
  currency: string;
  unit_amount: number | null;
  tax_behavior: string;
  lookup_key: string | null;
  metadata: Record<string, string>;
  created: number;
}

export interface Emission {
  method: string;
  path: string;
  /** `active` de la requête de liste, ou null. */
  active: string | null;
  lookupKey: string | null;
  idempotencyKey: string | null;
  /** Autorisation au moment de l'émission (fournie par le test). */
  authorized: boolean;
}

type Fault =
  /** La requête est traitée par « Stripe », puis la connexion se ferme (ECONNRESET) : le SDK renvoie une fois. */
  | { kind: "processed_then_reset" }
  /** Traitée, puis réponse perdue (erreur réseau non renvoyée par le SDK). */
  | { kind: "processed_then_lost" }
  /** Non traitée, réponse 500. */
  | { kind: "server_error" }
  /** Non traitée, refus définitif 400. */
  | { kind: "bad_request" }
  /** Liste tronquée (`has_more: true`). */
  | { kind: "has_more" };

interface FaultRule {
  match: (e: Emission) => boolean;
  fault: Fault;
}

export class SimulatedStripeHttp {
  readonly prices = new Map<string, SimPrice>();
  readonly emissions: Emission[] = [];
  /** Appelé PENDANT chaque requête, après son traitement : point d'arrêt déterministe. */
  during: ((e: Emission, index: number) => void) | null = null;
  private readonly idempotency = new Map<string, string>();
  private readonly faults: FaultRule[] = [];
  private seq = 0;

  private readonly authorized: () => boolean;
  private readonly productActive: boolean;

  constructor(authorized: () => boolean, productActive = true) {
    this.authorized = authorized;
    this.productActive = productActive;
  }

  /** Client HTTP du SDK branché sur ce simulateur (aucun réseau). */
  httpClient(): Stripe.HttpClient {
    return Stripe.createFetchHttpClient(((input: string | URL, init?: RequestInit) => this.handle(input, init)) as typeof fetch);
  }

  addPrice(price: Partial<SimPrice> & { id: string; product: string }): SimPrice {
    const full: SimPrice = {
      active: true, currency: "eur", unit_amount: 11_900, tax_behavior: "inclusive", lookup_key: null, metadata: {}, created: 1_796_000_000,
      ...price,
    };
    if (full.lookup_key) this.release(full.lookup_key, full.id);
    this.prices.set(full.id, full);
    return full;
  }

  /** Défaut injecté sur la PROCHAINE requête correspondante. */
  inject(match: (e: Emission) => boolean, fault: Fault): void {
    this.faults.push({ match, fault });
  }

  remove(priceId: string): void {
    this.prices.delete(priceId);
  }

  designated(lookupKey: string): string | null {
    return [...this.prices.values()].find((p) => p.lookup_key === lookupKey)?.id ?? null;
  }

  /** Prix portant cette clé de recherche, ou créés pour cette version (métadonnée). */
  pricesForVersion(versionKey: string): SimPrice[] {
    return [...this.prices.values()].filter((p) => p.metadata.heritage_price_version === versionKey);
  }

  count(method: string, pathPrefix: string): number {
    return this.emissions.filter((e) => e.method === method && e.path.startsWith(pathPrefix)).length;
  }

  private release(lookupKey: string, keep: string): void {
    for (const p of this.prices.values()) if (p.lookup_key === lookupKey && p.id !== keep) p.lookup_key = null;
  }

  private json(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "request-id": `req_sim_${this.seq}` } });
  }

  private view(p: SimPrice, expandProduct: boolean) {
    return {
      id: p.id, object: "price", active: p.active, billing_scheme: "per_unit", created: p.created, currency: p.currency, livemode: false,
      lookup_key: p.lookup_key, metadata: p.metadata, type: "one_time", unit_amount: p.unit_amount, tax_behavior: p.tax_behavior,
      product: expandProduct ? { id: p.product, object: "product", active: this.productActive } : p.product,
    };
  }

  private async handle(input: string | URL, init?: RequestInit): Promise<Response> {
    this.seq += 1;
    const url = new URL(String(input));
    if (url.hostname !== "api.stripe.com") throw new Error(`unexpected host ${url.hostname}`);
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    const body = new URLSearchParams(typeof init?.body === "string" ? init.body : "");
    const params = method === "GET" ? url.searchParams : body;
    const emission: Emission = {
      method, path: url.pathname, active: url.searchParams.get("active"),
      lookupKey: params.get("lookup_keys[0]") ?? params.get("lookup_key"), idempotencyKey: headers.get("idempotency-key"),
      authorized: this.authorized(),
    };
    this.emissions.push(emission);
    const index = this.faults.findIndex((rule) => rule.match(emission));
    const fault = index >= 0 ? this.faults.splice(index, 1)[0].fault : null;
    if (fault?.kind === "server_error") return this.json(500, { error: { type: "api_error", message: "simulated" } });
    if (fault?.kind === "bad_request") return this.json(400, { error: { type: "invalid_request_error", code: "parameter_invalid" } });

    const response = this.route(method, url, params, emission, fault);
    this.during?.(emission, this.emissions.length - 1);
    if (fault?.kind === "processed_then_reset") throw Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
    if (fault?.kind === "processed_then_lost") throw new TypeError("fetch failed");
    return response;
  }

  private route(method: string, url: URL, params: URLSearchParams, emission: Emission, fault: Fault | null): Response {
    const expandProduct = [...params.entries()].some(([k, v]) => k.startsWith("expand") && (v === "product" || v === "data.product"));
    if (method === "GET" && url.pathname === "/v1/prices") {
      const active = params.get("active");
      const keys = [...params.entries()].filter(([k]) => k.startsWith("lookup_keys")).map(([, v]) => v);
      const data = [...this.prices.values()].filter((p) => (active === null || String(p.active) === active) && (keys.length === 0 || (p.lookup_key !== null && keys.includes(p.lookup_key))));
      return this.json(200, { object: "list", url: "/v1/prices", has_more: fault?.kind === "has_more", data: data.map((p) => this.view(p, expandProduct)) });
    }
    const one = /^\/v1\/prices\/([A-Za-z0-9_]+)$/.exec(url.pathname);
    if (method === "GET" && one) {
      const p = this.prices.get(one[1]);
      return p ? this.json(200, this.view(p, expandProduct)) : this.json(404, { error: { type: "invalid_request_error", code: "resource_missing" } });
    }
    if (method === "POST" && url.pathname === "/v1/prices") {
      const key = emission.idempotencyKey ?? "";
      const known = this.idempotency.get(key);
      if (known) return this.json(200, this.view(this.prices.get(known)!, expandProduct));
      const lookup = params.get("lookup_key");
      if (lookup && this.designated(lookup)) return this.json(400, { error: { type: "invalid_request_error", code: "lookup_key_exists" } });
      const metadata: Record<string, string> = {};
      for (const [k, v] of params.entries()) {
        const m = /^metadata\[(.+)\]$/.exec(k);
        if (m) metadata[m[1]] = v;
      }
      const created = this.addPrice({
        id: `price_SimHttp${String(this.prices.size + 1).padStart(6, "0")}`, product: params.get("product") ?? "", currency: params.get("currency") ?? "",
        unit_amount: Number(params.get("unit_amount")), tax_behavior: params.get("tax_behavior") ?? "", lookup_key: lookup, metadata,
      });
      this.idempotency.set(key, created.id);
      return this.json(200, this.view(created, expandProduct));
    }
    if (method === "POST" && one) {
      const p = this.prices.get(one[1]);
      if (!p) return this.json(404, { error: { type: "invalid_request_error", code: "resource_missing" } });
      const lookup = params.get("lookup_key");
      if (lookup) {
        this.release(lookup, p.id);
        p.lookup_key = lookup;
      }
      return this.json(200, this.view(p, expandProduct));
    }
    throw new Error(`unexpected route ${method} ${url.pathname}`);
  }
}
