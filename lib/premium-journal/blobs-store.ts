// S2 — Store de production du journal : store de site du projet `hommages`
// (arbitrage PO, aucun projet ni relais nouveau). Même modèle d'accès que le
// registre des suppressions (Chef 15) : contexte Blobs injecté et vérifié
// (site attendu, déploiement de production), région eu-central-1, cohérence
// forte, délai par requête ; ÉCRITURE réservée au déploiement de production
// publié ; accès opérateur ponctuel (jeton créé pour une intervention puis
// révoqué) seulement pour la procédure de restauration.
import { getStore } from "@netlify/blobs";
import type { DeletionRegisterAccess } from "@/lib/owner/netlify-deletion-register";
import type { JournalStore } from "./premium-journal";

export const PREMIUM_JOURNAL_STORE = "heritage-premium-journal-v1";

export class JournalReadOnlyError extends Error {
  constructor() {
    super("premium journal: read-only for this deploy");
    this.name = "JournalReadOnlyError";
  }
}

/** null : aucun accès vérifié (préproduction, aperçu, contexte absent) — le journal n'est pas disponible. */
export function premiumJournalStore(access: DeletionRegisterAccess | null, deadline?: AbortSignal): JournalStore | null {
  if (!access) return null;
  const endpoints = access.mode === "runtime" ? { edgeURL: access.edgeURL, uncachedEdgeURL: access.uncachedEdgeURL } : {};
  const store = getStore({ name: PREMIUM_JOURNAL_STORE, siteID: access.siteID, token: access.token, ...endpoints,
    region: "eu-central-1", consistency: "strong", fetch: (input, init) => {
      const signals = [AbortSignal.timeout(3000)];
      if (init?.signal) signals.push(init.signal);
      if (deadline) signals.push(deadline);
      return fetch(input, { ...init, signal: AbortSignal.any(signals) });
    } });
  return {
    async set(key, value, options) {
      if (!access.writable) throw new JournalReadOnlyError();
      return store.set(key, value, options);
    },
    async getWithMetadata(key, options) {
      const stored = await store.getWithMetadata(key, options);
      return stored === null ? null : { data: stored.data, etag: stored.etag };
    },
    async list({ prefix }) {
      return { blobs: (await store.list({ prefix })).blobs.map((b) => ({ key: b.key })) };
    },
  };
}
