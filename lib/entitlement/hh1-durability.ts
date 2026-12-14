import { randomUUID, type KeyObject } from "node:crypto";
import { generateActivationKey } from "./activation-key";
import {
  assertRequest, canonical, decisionExpiry, digest, openCandidate, sealCandidate, verifySigned,
  type Candidate, type Decision, type Head, type Header, type Request, type Signed,
} from "./hh1-proof";

type Reservation = { candidate: Candidate; generation: number };
type Result = "applied" | "cancelled";

/**
 * No provider is selected here. The runtime has no entry point or adapter for
 * these writes until the independently qualified authority is integrated.
 */
export interface Hh1Projection {
  reserve(request: Request, candidateHash: string | null, replayPrior?: Candidate): Promise<Reservation>;
  advance(operationId: string, generation: number): Promise<void>;
  apply(decision: Decision, attestationDigest: string): Promise<Result>;
}

export interface Hh1Receipts {
  create(reference: string, envelope: string): Promise<void>;
  read(reference: string): Promise<string | null>;
}

export interface Hh1Authority {
  decision(operationId: string): Promise<Signed<Decision> | null>;
  /**
   * Never rolls back a generation or overrides a terminal decision. Confirm
   * serializes scope, operation, generation and chain head independently.
   */
  admit(header: Header, authorizationId: string): Promise<Signed<Decision> | null>;
  confirm(header: Header, candidateDigest: string, candidate: Candidate, accepted: boolean): Promise<Signed<Decision>>;
  head(challenge: string): Promise<Signed<Head>>;
  at(rank: number): Promise<Signed<Decision> | null>;
}

type Options = {
  environment: string;
  epoch: string;
  keyId: string;
  encryptionKey: Buffer;
  authorityKey: KeyObject;
  receipts: Hh1Receipts;
  authority: Hh1Authority;
  projection: Hh1Projection;
};

function reference(header: Pick<Header, "epoch" | "operationId" | "generation">): string {
  return `${header.epoch}/${header.operationId}/${header.generation}`;
}

export class Hh1Durability {
  constructor(private readonly options: Options) {}

  async execute(request: Request, accepted = true, retryGeneration?: number): Promise<{ outcome: Result; rawKey?: string }> {
    assertRequest(request);
    const existing = await this.options.authority.decision(request.operationId);
    if (existing) {
      const { decision, candidate } = await this.readDecision(existing);
      if (canonical(candidate.request) !== canonical(request)) throw new Error("HH1 operation parameters changed");
      const reserved = await this.options.projection.reserve(request, candidate.nextHash);
      return { outcome: await this.project(existing, decision, reserved.generation) };
    }

    const generated = request.kind === "issue" || request.kind === "replace" ? generateActivationKey() : undefined;
    const reservation = await this.options.projection.reserve(request, generated?.hash ?? null);
    const generation = retryGeneration ?? reservation.generation;
    if (generation !== reservation.generation && generation !== reservation.generation + 1) {
      throw new Error("Invalid HH1 retry generation");
    }
    const header = this.header(reservation.candidate, generation);
    const terminal = await this.options.authority.admit(header, request.authorizationId);
    if (terminal) {
      const { decision, candidate } = await this.readDecision(terminal);
      if (canonical(candidate) !== canonical(reservation.candidate)) throw new Error("HH1 candidate divergence");
      return { outcome: await this.project(terminal, decision, reservation.generation) };
    }
    if (generation !== reservation.generation) await this.options.projection.advance(request.operationId, generation);

    const name = reference(header);
    const proposed = sealCandidate(header, reservation.candidate, this.options.encryptionKey);
    await this.options.receipts.create(name, proposed);
    const stored = await this.options.receipts.read(name);
    if (stored === null || canonical(openCandidate(stored, header, this.options.encryptionKey)) !== canonical(reservation.candidate)) {
      throw new Error("HH1 candidate was not confirmed in storage");
    }
    const signed = await this.options.authority.confirm(header, digest(stored), reservation.candidate, accepted);
    const { candidate, decision } = await this.readDecision(signed);
    if (canonical(candidate) !== canonical(reservation.candidate)) throw new Error("HH1 candidate divergence");
    const outcome = await this.project(signed, decision, generation);
    if (outcome === "applied" && generated && candidate.nextHash === generated.hash) {
      return { outcome, rawKey: generated.rawKey };
    }
    return { outcome };
  }

  /**
   * The operator must first isolate the target and replay permanent closures.
   * Verify the complete challenged cut before any commercial write.
   */
  async replay(): Promise<number> {
    const challenge = randomUUID();
    const head = verifySigned("head", await this.options.authority.head(challenge), this.options.authorityKey);
    if (head.version !== 1 || head.environment !== this.options.environment || head.epoch !== this.options.epoch ||
        head.challenge !== challenge || head.frozen !== true || !Number.isSafeInteger(head.rank) || head.rank < 0) {
      throw new Error("Invalid HH1 recovery head");
    }
    const entries = [];
    const operations = new Set<string>();
    let previous: string | null = null;
    for (let rank = 1; rank <= head.rank; rank++) {
      const entry = await this.options.authority.at(rank);
      if (entry === null) throw new Error("Incomplete HH1 chain");
      const proof = await this.readDecision(entry);
      if (proof.decision.rank !== rank || proof.decision.previous !== previous || operations.has(proof.decision.operationId)) {
        throw new Error("Divergent HH1 chain");
      }
      operations.add(proof.decision.operationId);
      previous = digest(canonical(entry.value));
      entries.push({ ...proof, entry });
    }
    if (previous !== head.digest) throw new Error("HH1 recovery head mismatch");
    const check = randomUUID();
    const current = verifySigned("head", await this.options.authority.head(check), this.options.authorityKey);
    if (canonical(current) !== canonical({ ...head, challenge: check })) throw new Error("HH1 recovery cut moved");
    for (const { candidate, decision, entry } of entries) {
      const reserved = await this.options.projection.reserve(candidate.request, candidate.nextHash, candidate);
      if (canonical(reserved.candidate) !== canonical(candidate)) throw new Error("HH1 replay prior state mismatch");
      await this.project(entry, decision, reserved.generation);
    }
    return entries.length;
  }

  private header(candidate: Candidate, generation: number): Header {
    return {
      version: 1, environment: this.options.environment, epoch: this.options.epoch,
      operationId: candidate.request.operationId, generation, keyId: this.options.keyId,
      parametersDigest: digest(canonical(candidate.request)),
    };
  }

  private async readDecision(signed: Signed<Decision>): Promise<{ candidate: Candidate; decision: Decision }> {
    const decision = verifySigned("decision", signed, this.options.authorityKey);
    if (decision.version !== 1 || decision.environment !== this.options.environment || decision.epoch !== this.options.epoch ||
        typeof decision.accepted !== "boolean" ||
        !Number.isSafeInteger(decision.generation) || decision.generation < 1 ||
        !Number.isSafeInteger(decision.rank) || decision.rank < 1) throw new Error("Invalid HH1 decision");
    const candidateText = await this.options.receipts.read(reference(decision));
    if (candidateText === null || digest(candidateText) !== decision.candidateDigest) throw new Error("HH1 decision receipt missing");
    const stored: Header = JSON.parse(candidateText).header;
    const expected: Header = {
      version: 1, environment: this.options.environment, epoch: this.options.epoch, operationId: decision.operationId,
      generation: decision.generation, keyId: this.options.keyId, parametersDigest: stored.parametersDigest,
    };
    const candidate = openCandidate(candidateText, expected, this.options.encryptionKey);
    if (decision.expiresAt !== (decision.accepted ? decisionExpiry(candidate, decision.decidedAt) : null)) {
      throw new Error("Unexpected HH1 decision expiry");
    }
    return { candidate, decision };
  }

  private async project(signed: Signed<Decision>, decision: Decision, currentGeneration: number): Promise<Result> {
    for (let generation = currentGeneration + 1; generation <= decision.generation; generation++) {
      await this.options.projection.advance(decision.operationId, generation);
    }
    return this.options.projection.apply(decision, digest(canonical(signed)));
  }
}
