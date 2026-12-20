// T5-B2 — vague 2, lot B2.3. Spécification : docs/hh1-adaptateur-blobs.md.
//
// Implémente les ports Hh1Authority et Hh1Receipts (hh1-durability.ts) sur
// Netlify Blobs, sans les modifier, avec writeDecision comme seule primitive
// d'écriture. Sémantique alignée sur la fixture de test T1
// (scripts/db/hh1-t1-authority-fixture.ts) : admission par génération, portée
// d'autorisation, confirmation périmée refusée, gel, chaîne signée.
//
// Clés (préfixe hh1/<epoch>/) :
//   receipt/<op>/<gen>  create            enveloppe scellée
//   scope/<authz>       create            opération liée à l'autorisation
//   op/<op>             create, replace   {generation, parametersDigest, intent}
//   rank/<n>            create            Signed<Decision>
//   done/<op>           create            rang de la décision
//   head                create, replace   {rank, digest, frozen}
//
// I1 Une décision par opération : l'intention est fixée par CAS sur l'état
//    d'opération, qui sérialise aussi admission et confirmation (aucun retour
//    de génération, aucune confirmation périmée).
// I2 Un rang par décision, une décision par rang : la queue est parcourue
//    depuis la tête avant toute réclamation, et `done` est écrit pour chaque
//    rang avant que la tête ne le dépasse.
// I3 La tête est un indice ; elle ne précède jamais `done`.
// I4 Le gel est définitif dans l'époque ; une queue au-delà d'une tête gelée
//    est une anomalie (fail-closed).
//
// Vague 3 (R2) — coût réduit sans affaiblir I1–I4 :
// - cache des clés IMMUABLES (receipt, scope, rank, done) : création seule,
//   jamais remplacées ni effacées, une valeur lue (ou prouvée écrite) ne
//   change plus. Une ABSENCE n'est jamais mise en cache, et op/ et head, qui
//   sont remplacés par CAS, sont toujours relus ;
// - la tête lue pour le contrôle de gel sert d'indice à chain() : lue avant
//   l'index, elle reste une borne inférieure valide (voir chain) ;
// - `trustAck` (C2, prouvé en T5-B1) : un `modified:true` dispense de la
//   relecture ; toute issue ambiguë reste relue (writeDecision, W4/W5).
// Une instance sert une seule requête (comme son `deadline`).
//
// Aucun runtime n'importe ce module en vague 2 (verrou no-runtime-import).
import { sign, type KeyObject } from "node:crypto";
import { writeDecision, type DecisionOutcome, type DecisionStore } from "../blobs/write-decision";
import type { Hh1Authority, Hh1Receipts } from "./hh1-durability";
import {
  canonical, decisionExpiry, digest, opaqueId, openCandidate,
  type Candidate, type Decision, type Head, type Header, type Signed,
} from "./hh1-proof";

export type Hh1BlobsAuthorityOptions = {
  environment: string;
  epoch: string;
  keyId: string;
  encryptionKey: Buffer;
  /** K_sig de l'époque (privée). Réside uniquement sur le projet dédié. */
  signingKey: KeyObject;
  /** Store région + cohérence forte (C6), dont le `fetch` est lié à `deadline`. */
  store: DecisionStore;
  /** Échéance de la requête en cours, transmise à chaque writeDecision. */
  deadline?: AbortSignal;
  now?: () => string;
  /** Accepter `modified:true` sans relecture (C2). Par défaut false : relecture systématique. */
  trustAck?: boolean;
};

type Intent = { candidateDigest: string; accepted: boolean; decidedAt: string; expiresAt: string | null };
type OperationState = { generation: number; parametersDigest: string; intent: Intent | null };
type StoredHead = { rank: number; digest: string | null; frozen: boolean };
type Condition = { kind: "create" } | { kind: "replace"; expectedEtag: string };
type HeadRead = { head: StoredHead; etag: string | null };
const IMMUTABLE = ["receipt", "scope", "rank", "done"] as const;

/** Issue inconnue (réseau, échéance) : jamais un refus ; la reprise identique tranchera. */
export class Hh1AuthorityUnresolved extends Error {
  constructor(step: string) {
    super(`HH1 authority outcome unresolved at ${step}`);
    this.name = "Hh1AuthorityUnresolved";
  }
}

const strong = { type: "text", consistency: "strong" } as const;
const MAX_CAS_ATTEMPTS = 16;

/** Disposition des clés, partagée avec le puits de reconstruction S1 (hh1-sinks/blobs-sink.ts). */
export function hh1BlobKey(epoch: string, ...parts: string[]): string {
  return ["hh1", epoch, ...parts].join("/");
}

export class Hh1BlobsAuthority implements Hh1Authority, Hh1Receipts {
  private readonly now: () => string;
  /** Valeurs déjà établies des clés immuables (jamais une absence). */
  private readonly settled = new Map<string, string>();

  constructor(private readonly options: Hh1BlobsAuthorityOptions) {
    if (!opaqueId.test(options.epoch)) throw new Error("Invalid HH1 epoch");
    if (options.signingKey.type !== "private" || options.signingKey.asymmetricKeyType !== "ed25519") {
      throw new Error("HH1 signing key must be a private Ed25519 key");
    }
    this.now = options.now ?? (() => new Date().toISOString());
  }

  // --- primitives ------------------------------------------------------------

  private path(...parts: string[]): string {
    return hh1BlobKey(this.options.epoch, ...parts);
  }

  private immutable(key: string): boolean {
    return IMMUTABLE.some((family) => key.startsWith(this.path(family) + "/"));
  }

  private settle(key: string, value: string): string {
    if (this.immutable(key)) this.settled.set(key, value);
    return value;
  }

  private async load(key: string): Promise<{ data: string; etag: string | null } | null> {
    if (this.options.deadline?.aborted) throw new Hh1AuthorityUnresolved("deadline");
    const known = this.settled.get(key);
    if (known !== undefined) return { data: known, etag: null };
    let found: { data: string; etag?: string } | null;
    try {
      found = await this.options.store.getWithMetadata(key, strong);
    } catch {
      // Lecture impossible (réseau, échéance) : issue inconnue, jamais un refus. Message non propagé (W8).
      throw new Hh1AuthorityUnresolved("read");
    }
    if (found === null) return null;
    this.settle(key, found.data);
    return { data: found.data, etag: found.etag ?? null };
  }

  private put(key: string, value: string, condition: Condition): Promise<DecisionOutcome> {
    return writeDecision(this.options.store, key, value, condition,
      { deadline: this.options.deadline, trustAck: this.options.trustAck === true });
  }

  /** Création idempotente : rend la valeur stockée (la nôtre ou l'existante). */
  private async createOnce(key: string, value: string, step: string): Promise<string> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const outcome = await this.put(key, value, { kind: "create" });
      if (outcome.outcome === "won") return this.settle(key, value);
      if (outcome.outcome === "lost") return this.settle(key, outcome.current.value);
      if (outcome.outcome === "unresolved") throw new Hh1AuthorityUnresolved(step);
      // absent : rien n'est écrit, la tentative identique est sûre.
    }
    throw new Hh1AuthorityUnresolved(step);
  }

  private attest<T extends Decision | Head>(domain: "decision" | "head", value: T): Signed<T> {
    return { value, signature: sign(null, Buffer.from(`heritage-hh1-v1:${domain}:\n${canonical(value)}`),
      this.options.signingKey).toString("hex") };
  }

  private async loadHead(): Promise<HeadRead> {
    const found = await this.load(this.path("head"));
    if (found === null) return { head: { rank: 0, digest: null, frozen: false }, etag: null };
    const head = JSON.parse(found.data) as StoredHead;
    if (canonical(head) !== found.data || !Number.isSafeInteger(head.rank) || head.rank < 0 || typeof head.frozen !== "boolean") {
      throw new Error("Invalid HH1 stored head");
    }
    return { head, etag: found.etag };
  }

  private async loadState(operationId: string): Promise<{ state: OperationState; etag: string } | null> {
    const found = await this.load(this.path("op", operationId));
    if (found === null) return null;
    const state = JSON.parse(found.data) as OperationState;
    if (canonical(state) !== found.data || !Number.isSafeInteger(state.generation) || state.generation < 1 || !found.etag) {
      throw new Error("Invalid HH1 operation state");
    }
    return { state, etag: found.etag };
  }

  private async entry(rank: number): Promise<Signed<Decision> | null> {
    const found = await this.load(this.path("rank", String(rank)));
    if (found === null) return null;
    return this.parseEntry(found.data, rank);
  }

  private parseEntry(text: string, rank: number): Signed<Decision> {
    const entry = JSON.parse(text) as Signed<Decision>;
    if (canonical(entry) !== text || entry.value?.rank !== rank || entry.value.epoch !== this.options.epoch ||
        entry.value.environment !== this.options.environment) throw new Error("Invalid HH1 chain entry");
    return entry;
  }

  // --- Hh1Receipts -----------------------------------------------------------

  private receiptPath(reference: string): string {
    const [epoch, operationId, generation, ...rest] = reference.split("/");
    if (rest.length || epoch !== this.options.epoch || !opaqueId.test(operationId ?? "") || !/^[1-9]\d*$/.test(generation ?? "")) {
      throw new Error("Invalid HH1 receipt reference");
    }
    return this.path("receipt", operationId, generation);
  }

  /** Une autre enveloppe du même candidat est légitime (nonce aléatoire) : execute() compare le candidat. */
  async create(reference: string, envelope: string): Promise<void> {
    await this.createOnce(this.receiptPath(reference), envelope, "receipt");
  }

  async read(reference: string): Promise<string | null> {
    return (await this.load(this.receiptPath(reference)))?.data ?? null;
  }

  // --- Hh1Authority ----------------------------------------------------------

  async decision(operationId: string): Promise<Signed<Decision> | null> {
    const current = await this.loadState(operationId);
    if (current?.state.intent) return this.chain(operationId, current.state);
    // Chaîne reconstruite (B2.4) : l'état d'opération n'est pas recopié, la chaîne et son index font foi.
    const indexed = await this.load(this.path("done", operationId));
    if (indexed === null) return null;
    const found = await this.entry(Number(indexed.data));
    if (found?.value.operationId !== operationId) throw new Error("HH1 index points to another decision");
    return found;
  }

  async admit(header: Header, authorizationId: string): Promise<Signed<Decision> | null> {
    const head = await this.loadHead();
    if (head.head.frozen) throw new Error("HH1 authority frozen");
    this.assertScope(header);
    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
      const current = await this.loadState(header.operationId);
      if (current?.state.intent) return this.chain(header.operationId, current.state, head);
      if (current ? current.state.parametersDigest !== header.parametersDigest ||
          ![current.state.generation, current.state.generation + 1].includes(header.generation) : header.generation !== 1) {
        throw new Error("HH1 stale generation or scope");
      }
      const owner = await this.createOnce(this.path("scope", authorizationId), header.operationId, "scope");
      if (owner !== header.operationId) throw new Error("HH1 stale generation or scope");
      if (current?.state.generation === header.generation) return null;
      const next: OperationState = { generation: header.generation, parametersDigest: header.parametersDigest, intent: null };
      const outcome = await this.put(this.path("op", header.operationId), canonical(next),
        current ? { kind: "replace", expectedEtag: current.etag } : { kind: "create" });
      if (outcome.outcome === "won") return null;
      if (outcome.outcome === "unresolved") throw new Hh1AuthorityUnresolved("admission");
      // lost (concurrence) ou absent : relire et réévaluer.
    }
    throw new Hh1AuthorityUnresolved("admission contention");
  }

  async confirm(header: Header, candidateDigest: string, candidate: Candidate, accepted: boolean): Promise<Signed<Decision>> {
    const head = await this.loadHead();
    if (head.head.frozen) throw new Error("HH1 authority frozen");
    this.assertScope(header);
    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
      const current = await this.loadState(header.operationId);
      if (current?.state.intent) return this.chain(header.operationId, current.state, head);
      const owner = await this.load(this.path("scope", candidate.request.authorizationId));
      if (!current || current.state.generation !== header.generation || current.state.parametersDigest !== header.parametersDigest ||
          owner?.data !== header.operationId) throw new Error("HH1 stale confirmation");
      const stored = await this.read(`${header.epoch}/${header.operationId}/${header.generation}`);
      if (stored === null || digest(stored) !== candidateDigest ||
          canonical(openCandidate(stored, header, this.options.encryptionKey)) !== canonical(candidate)) {
        throw new Error("Invalid HH1 confirmation");
      }
      const decidedAt = this.now();
      const intent: Intent = { candidateDigest, accepted, decidedAt,
        expiresAt: accepted ? decisionExpiry(candidate, decidedAt) : null };
      const next: OperationState = { ...current.state, intent };
      const outcome = await this.put(this.path("op", header.operationId), canonical(next),
        { kind: "replace", expectedEtag: current.etag });
      if (outcome.outcome === "won") return this.chain(header.operationId, next, head);
      if (outcome.outcome === "unresolved") throw new Hh1AuthorityUnresolved("confirmation");
      if (outcome.outcome === "absent") throw new Error("HH1 operation state vanished");
      // lost : une admission ou une confirmation concurrente a gagné ; relire.
    }
    throw new Hh1AuthorityUnresolved("confirmation contention");
  }

  async head(challenge: string): Promise<Signed<Head>> {
    const { head } = await this.loadHead();
    const tail = await this.tail(head.rank);
    if (head.frozen && tail.rank !== head.rank) throw new Error("HH1 chain extends beyond a frozen head");
    return this.attest("head", { version: 1, environment: this.options.environment, epoch: this.options.epoch, challenge,
      frozen: head.frozen, rank: tail.rank, digest: tail.digest });
  }

  async at(rank: number): Promise<Signed<Decision> | null> {
    if (!Number.isSafeInteger(rank) || rank < 1) return null;
    return this.entry(rank);
  }

  /**
   * Procédure d'exploitation (hors port) : gèle la coupe courante. Toute
   * écriture de décision ultérieure est refusée ; replay() devient possible.
   */
  async freeze(): Promise<{ rank: number; digest: string | null }> {
    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
      const { head, etag } = await this.loadHead();
      const tail = await this.tail(head.rank);
      if (head.frozen) {
        if (tail.rank !== head.rank) throw new Error("HH1 chain extends beyond a frozen head");
        return { rank: head.rank, digest: head.digest };
      }
      await this.indexTail(head.rank, tail.rank);
      const frozen: StoredHead = { rank: tail.rank, digest: tail.digest, frozen: true };
      const outcome = await this.put(this.path("head"), canonical(frozen),
        etag ? { kind: "replace", expectedEtag: etag } : { kind: "create" });
      if (outcome.outcome === "unresolved") throw new Hh1AuthorityUnresolved("freeze");
    }
    throw new Hh1AuthorityUnresolved("freeze contention");
  }

  // --- chaîne -----------------------------------------------------------------

  private assertScope(header: Header) {
    if (header.version !== 1 || header.epoch !== this.options.epoch || header.environment !== this.options.environment ||
        header.keyId !== this.options.keyId || !opaqueId.test(header.operationId)) {
      throw new Error("HH1 stale generation or scope");
    }
  }

  /** Dernier rang réellement présent à partir d'un indice de tête, et son digest. */
  private async tail(fromRank: number): Promise<{ rank: number; digest: string | null; entries: Signed<Decision>[] }> {
    let rank = fromRank;
    let last = rank > 0 ? await this.entry(rank) : null;
    if (rank > 0 && last === null) throw new Error("HH1 head points to a missing rank");
    const entries: Signed<Decision>[] = [];
    for (;;) {
      const next = await this.entry(rank + 1);
      if (next === null) break;
      rank++;
      last = next;
      entries.push(next);
    }
    return { rank, digest: last ? digest(canonical(last.value)) : null, entries };
  }

  /** Écrit `done` pour les rangs (from, to] : condition préalable à toute avance de tête (I3). */
  private async indexTail(from: number, to: number): Promise<void> {
    for (let rank = from + 1; rank <= to; rank++) {
      const entry = await this.entry(rank);
      if (entry === null) throw new Error("HH1 chain gap below its tail");
      const stored = await this.createOnce(this.path("done", entry.value.operationId), String(rank), "index");
      if (stored !== String(rank)) throw new Error("HH1 operation chained twice");
    }
  }

  /**
   * Insère (ou retrouve) la décision d'une opération dont l'intention est fixée. Idempotent.
   * `hint` : une tête lue plus tôt dans la même requête, toujours AVANT la lecture de l'index ci-dessous.
   */
  private async chain(operationId: string, state: OperationState, hint?: HeadRead): Promise<Signed<Decision>> {
    const intent = state.intent!;
    // Ordre impératif : la tête AVANT l'index. Tous les rangs ≤ head.rank ont
    // leur `done` (I3) et `done` n'est jamais effacé : un index absent lu après
    // la tête prouve que l'opération n'occupe aucun rang ≤ head.rank, donc que
    // le parcours depuis head.rank + 1 la trouvera si elle est déjà chaînée.
    // Une tête plus ancienne (l'indice) n'est qu'une borne plus basse : le
    // raisonnement tient, le parcours est seulement plus long.
    const read = hint ?? await this.loadHead();
    const { head } = read;
    const indexed = await this.load(this.path("done", operationId));
    if (indexed) {
      const found = await this.entry(Number(indexed.data));
      if (found?.value.operationId !== operationId) throw new Error("HH1 index points to another decision");
      // Reprise : la tête a pu rester en retard si son avance avait été interrompue.
      if (head.rank < found.value.rank) {
        await this.indexTail(head.rank, found.value.rank);
        await this.advanceHead(found.value.rank, digest(canonical(found.value)), read);
      }
      return found;
    }
    let previous = head.rank > 0 ? await this.entry(head.rank) : null;
    let rank = head.rank + 1;
    let mine: Signed<Decision> | null = null;
    while (mine === null) {
      const existing = await this.entry(rank);
      if (existing) {
        if (existing.value.operationId === operationId) mine = existing;
        else { previous = existing; rank++; }
        continue;
      }
      if (head.frozen) throw new Error("HH1 authority frozen");
      const decision: Decision = {
        version: 1, environment: this.options.environment, epoch: this.options.epoch, rank,
        previous: previous ? digest(canonical(previous.value)) : null, operationId, generation: state.generation,
        candidateDigest: intent.candidateDigest, accepted: intent.accepted, decidedAt: intent.decidedAt, expiresAt: intent.expiresAt,
      };
      // Ed25519 est déterministe et l'intention fixe decidedAt : deux instances
      // qui réclament ce rang pour cette opération écrivent les mêmes octets.
      const stored = await this.createOnce(this.path("rank", String(rank)), canonical(this.attest("decision", decision)), "rank");
      const winner = this.parseEntry(stored, rank);
      if (winner.value.operationId === operationId) mine = winner;
      else { previous = winner; rank++; }
    }
    await this.indexTail(head.rank, rank);
    await this.advanceHead(rank, digest(canonical(mine.value)), read);
    return mine;
  }

  /** Avance la tête jusqu'à `rank` (jamais en arrière). Échec sans gravité : la tête est un indice. */
  private async advanceHead(rank: number, entryDigest: string, hint?: HeadRead): Promise<void> {
    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
      // Premier essai sur l'etag déjà lu : s'il est périmé, le CAS échoue et la tête est relue.
      const { head, etag } = attempt === 0 && hint ? hint : await this.loadHead();
      if (head.rank >= rank || head.frozen) return;
      const next: StoredHead = { rank, digest: entryDigest, frozen: false };
      const outcome = await this.put(this.path("head"), canonical(next),
        etag ? { kind: "replace", expectedEtag: etag } : { kind: "create" });
      if (outcome.outcome === "won" || outcome.outcome === "unresolved") return;
    }
  }
}
