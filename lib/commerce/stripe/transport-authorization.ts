import { AsyncLocalStorage } from "node:async_hooks";
import Stripe from "stripe";

/**
 * SERVER ONLY. Chef 10, 10-C.2-R2 — autorisation à la frontière de TRANSPORT.
 *
 * Une méthode de l'adaptateur Stripe peut émettre plusieurs requêtes HTTP :
 * deux lectures de liste (`findPricesByLookupKey`), ou un RENVOI automatique
 * du SDK épinglé (stripe 23.2.0, `RequestSender._shouldRetry`) après une
 * connexion fermée (`ECONNRESET`, `EPIPE`) — y compris avec
 * `maxNetworkRetries: 0`, et alors que la première requête a pu être traitée.
 * Toutes ces émissions passent par `HttpClient.makeRequest`, et par lui seul :
 * c'est là que la décision est appliquée.
 *
 * Une opération tarifaire administrative ouvre une PORTÉE (`runWithTransportAuthorization`)
 * portant son contrôle d'autorisation. Le client HTTP gardé rappelle ce
 * contrôle IMMÉDIATEMENT avant CHAQUE émission de la portée, sans cache ;
 * un refus empêche l'émission et marque la portée (`denied`), que l'appelant
 * transforme en arrêt de l'opération — jamais en résultat partiel.
 *
 * Hors portée : les autres autorités (paiement familial, webhooks,
 * rapprochements techniques) ne sont pas concernées et passent sans
 * contrôle — sauf sur un client créé en mode `required` (gestion du tarif),
 * qui REFUSE toute émission hors portée (fermé par défaut).
 */

export interface TransportScope {
  /** Contrôle d'autorisation frais, rappelé avant chaque émission. */
  readonly check: () => Promise<boolean>;
  /** Une émission a été refusée dans cette portée. */
  denied: boolean;
  /** Émissions effectivement transmises au transport. */
  emitted: number;
}

const storage = new AsyncLocalStorage<TransportScope>();

export function transportScope(check: () => Promise<boolean>): TransportScope {
  return { check, denied: false, emitted: 0 };
}

/** Exécute `run` dans la portée : chaque requête HTTP émise par un client gardé y est contrôlée. */
export function runWithTransportAuthorization<T>(scope: TransportScope, run: () => Promise<T>): Promise<T> {
  return storage.run(scope, run);
}

/** Erreur de transport levée à la place d'une émission refusée (jamais envoyée). */
export class TransportAuthorizationRefused extends Error {
  constructor(reason: "refused" | "outside_scope") {
    super(`stripe transport authorization ${reason}`);
    this.name = "TransportAuthorizationRefused";
  }
}

export type TransportAuthorizationMode = "when_scoped" | "required";

/**
 * Client HTTP du SDK, gardé. `when_scoped` : contrôle dans une portée, transparent
 * ailleurs. `required` : toute émission hors portée est refusée.
 */
export class AuthorizedHttpClient extends Stripe.HttpClient {
  // Champs explicites (pas de propriétés de paramètres) : le module est aussi
  // chargé par Node en mode « strip-types » (recettes PostgreSQL).
  private readonly inner: Stripe.HttpClient;
  private readonly mode: TransportAuthorizationMode;

  constructor(inner: Stripe.HttpClient, mode: TransportAuthorizationMode) {
    super();
    this.inner = inner;
    this.mode = mode;
  }

  getClientName(): string {
    return this.inner.getClientName();
  }

  async makeRequest(...args: Parameters<Stripe.HttpClient["makeRequest"]>): ReturnType<Stripe.HttpClient["makeRequest"]> {
    const scope = storage.getStore();
    if (scope === undefined) {
      if (this.mode === "required") throw new TransportAuthorizationRefused("outside_scope");
      return this.inner.makeRequest(...args);
    }
    if (scope.denied || !(await scope.check())) {
      scope.denied = true;
      throw new TransportAuthorizationRefused("refused");
    }
    // Aucune attente entre le contrôle et l'émission.
    scope.emitted += 1;
    return this.inner.makeRequest(...args);
  }
}
