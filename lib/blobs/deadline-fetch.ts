// T5-B2 — vague 2, lot B2.7. `fetch` à passer à getStore({ fetch }) pour que
// l'échéance d'une requête annule réellement la requête HTTP en vol, et que
// les réessais internes du SDK (5, espacés de 5 s, non configurables)
// échouent ensuite sans émettre de requête réseau. Chaque tentative est en
// outre bornée par `attemptTimeoutMs` (C7 : 3 s).
//
// writeDecision cesse d'émettre à l'échéance ; ce fetch fait le reste : la
// requête déjà partie est coupée (preuve : lib/blobs/deadline-fetch.test.ts).
// Neutre, sans dépendance de domaine ; non branché en vague 2.

export const DEFAULT_ATTEMPT_TIMEOUT_MS = 3_000;

export function deadlineFetch(deadline: AbortSignal | undefined, attemptTimeoutMs: number = DEFAULT_ATTEMPT_TIMEOUT_MS,
  base: typeof fetch = globalThis.fetch): typeof fetch {
  if (!Number.isFinite(attemptTimeoutMs) || attemptTimeoutMs <= 0) throw new Error("deadlineFetch: invalid attempt timeout");
  return (input, init = {}) => {
    const signals = [AbortSignal.timeout(attemptTimeoutMs)];
    if (deadline) signals.push(deadline);
    if (init.signal) signals.push(init.signal);
    return base(input, { ...init, signal: AbortSignal.any(signals) });
  };
}
