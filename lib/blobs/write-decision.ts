// T5-B2 — vague 1, lot B2.2. Contrat figé dans docs/hh1-t5b2-vague1-contrats.md.
//
// Écriture conditionnelle d'une décision dans Netlify Blobs, avec la seule
// lecture de la réponse jugée sûre par la campagne réelle T5-B1 :
//
// - un `modified:true` est une preuve (C2), mais la réponse peut se perdre ;
// - un `modified:false`, une exception ou une interruption ne prouvent RIEN :
//   la campagne a mesuré 40/40 gagnants réels ayant reçu `modified:false`
//   (perte de réponse côté SDK) et 62 gagnants récupérés après une exception
//   côté application. Seule une relecture forte tranche (C3).
//
// Le module est volontairement neutre : aucune dépendance de domaine (HH1,
// registre des suppressions), aucune politique de nouvelle tentative, aucune
// génération de valeur. Il n'est branché sur aucun chemin runtime en vague 1.

/** Sous-ensemble du `Store` de `@netlify/blobs` utilisé ; un `Store` réel s'y conforme. */
export interface DecisionStore {
  set(key: string, value: string, options: { onlyIfNew: true } | { onlyIfMatch: string }):
    Promise<{ modified: boolean; etag?: string }>;
  getWithMetadata(key: string, options: { type: "text"; consistency: "strong" }):
    Promise<{ data: string; etag?: string } | null>;
}

export type DecisionCondition = { kind: "create" } | { kind: "replace"; expectedEtag: string };

export type DecisionOutcome =
  /** La valeur stockée est exactement la nôtre. */
  | { outcome: "won"; etag: string | null; via: "ack" | "readback" }
  /** Une autre valeur occupe la clé : décision définitive contre nous. */
  | { outcome: "lost"; current: { value: string; etag: string | null } }
  /**
   * Relecture forte : clé vide. En création, rien n'a été écrit et une
   * nouvelle tentative identique est sûre. En remplacement, la clé a disparu :
   * anomalie à remonter, jamais un refus.
   */
  | { outcome: "absent" }
  /** Ni preuve ni relecture exploitable : l'issue reste inconnue, jamais un refus. */
  | { outcome: "unresolved"; cause: "readback-failed" | "deadline" };

export interface WriteDecisionOptions {
  /** Accepter `modified:true` sans relecture (C2). Par défaut : false, on relit toujours. */
  trustAck?: boolean;
  /** Échéance de l'appelant. Une fois dépassée, aucune requête nouvelle n'est émise. */
  deadline?: AbortSignal;
}

export class WriteDecisionArgumentError extends Error {
  constructor(reason: string) {
    super(`writeDecision: argument invalide (${reason})`);
    this.name = "WriteDecisionArgumentError";
  }
}

const strong = { type: "text", consistency: "strong" } as const;

function validate(key: unknown, value: unknown, condition: unknown) {
  if (typeof key !== "string" || key.length === 0) throw new WriteDecisionArgumentError("clé vide");
  if (typeof value !== "string" || value.length === 0) throw new WriteDecisionArgumentError("valeur vide");
  const c = condition as DecisionCondition | null;
  if (!c || (c.kind !== "create" && c.kind !== "replace")) throw new WriteDecisionArgumentError("condition inconnue");
  if (c.kind === "replace" && (typeof c.expectedEtag !== "string" || c.expectedEtag.length === 0)) {
    throw new WriteDecisionArgumentError("etag attendu vide");
  }
}

/** Exécute `task` sauf si l'échéance est passée ; une échéance atteinte en vol l'emporte. */
async function bounded<T>(task: () => Promise<T>, deadline: AbortSignal | undefined): Promise<T | "deadline"> {
  if (!deadline) return task();
  if (deadline.aborted) return "deadline";
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<"deadline">((resolve) => {
    onAbort = () => resolve("deadline");
    deadline.addEventListener("abort", onAbort, { once: true });
  });
  const running = task();
  // La requête lancée peut encore aboutir après l'échéance : on l'abandonne
  // sans laisser de rejet non traité. C'est précisément le cas « réponse
  // perdue » que la relecture d'une tentative identique résoudra.
  running.catch(() => undefined);
  try {
    return await Promise.race([running, aborted]);
  } finally {
    deadline.removeEventListener("abort", onAbort!);
  }
}

/**
 * W1–W8, docs/hh1-t5b2-vague1-contrats.md. Une seule écriture conditionnelle,
 * au plus une relecture forte, aucune nouvelle tentative interne. Ne rejette
 * que sur argument invalide ; tout incident réseau devient une issue typée.
 */
export async function writeDecision(store: DecisionStore, key: string, value: string,
  condition: DecisionCondition, options: WriteDecisionOptions = {}): Promise<DecisionOutcome> {
  validate(key, value, condition);
  const { trustAck = false, deadline } = options;
  if (deadline?.aborted) return { outcome: "unresolved", cause: "deadline" };

  const setOptions = condition.kind === "create"
    ? { onlyIfNew: true as const }
    : { onlyIfMatch: condition.expectedEtag };

  let ack: { modified: boolean; etag?: string } | null = null;
  try {
    const result = await bounded(() => store.set(key, value, setOptions), deadline);
    if (result !== "deadline") ack = result;
  } catch {
    // W4 : une exception ne dit pas si l'écriture a eu lieu. Le message n'est
    // pas propagé (W8) : il peut contenir l'URL, donc la clé.
  }
  if (ack?.modified === true && trustAck) return { outcome: "won", etag: ack.etag ?? null, via: "ack" };

  // W4/W5 : relecture forte, seule source de vérité hors accusé fiable.
  let stored: { data: string; etag?: string } | null;
  try {
    const result = await bounded(() => store.getWithMetadata(key, strong), deadline);
    if (result === "deadline") return { outcome: "unresolved", cause: "deadline" };
    stored = result;
  } catch {
    return { outcome: "unresolved", cause: "readback-failed" };
  }
  if (stored === null) return { outcome: "absent" };
  if (typeof stored.data !== "string") return { outcome: "unresolved", cause: "readback-failed" };
  if (stored.data === value) return { outcome: "won", etag: stored.etag ?? null, via: "readback" };
  return { outcome: "lost", current: { value: stored.data, etag: stored.etag ?? null } };
}
