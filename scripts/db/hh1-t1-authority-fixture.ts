import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import type { Hh1Authority, Hh1Receipts } from "../../lib/entitlement/hh1-durability";
import {
  canonical, decisionExpiry, digest, openCandidate, type Candidate, type Decision, type Head, type Header, type Signed,
} from "../../lib/entitlement/hh1-proof";

/** Test-only fixture, independent of the disposable SQL database. */
export class Hh1AuthorityFixture implements Hh1Receipts, Hh1Authority {
  readonly environment = "isolated";
  readonly epoch = "00000000-0000-4000-8000-000000000001";
  readonly keyId = "test-key";
  readonly encryptionKey = Buffer.alloc(32, 97);
  readonly authorityKey: KeyObject;
  private readonly signingKey: KeyObject;
  readonly objects = new Map<string, string>();
  private readonly active = new Map<string, { generation: number; parameters: string }>();
  private readonly decisions = new Map<string, Signed<Decision>>();
  private readonly scopes = new Map<string, string>();
  readonly chain: Signed<Decision>[] = [];
  frozen = false;
  now = "2026-01-31T12:00:00.000Z";
  failOnce: "before-object" | "after-object" | "before-confirm" | "after-confirm" | null = null;

  constructor() {
    if (process.env.NODE_ENV !== "test") throw new Error("HH1 fixture is test-only");
    const pair = generateKeyPairSync("ed25519");
    this.authorityKey = pair.publicKey;
    this.signingKey = pair.privateKey;
  }

  private crash(point: NonNullable<Hh1AuthorityFixture["failOnce"]>) {
    if (point !== this.failOnce) return;
    this.failOnce = null;
    throw new Error(`Interrupted at ${point}`);
  }

  private sign<T extends Head | Decision>(domain: "head" | "decision", value: T): Signed<T> {
    return {
      value,
      signature: sign(null, Buffer.from(`heritage-hh1-v1:${domain}:\n${canonical(value)}`), this.signingKey).toString("hex"),
    };
  }

  async create(reference: string, envelope: string) {
    this.crash("before-object");
    if (!this.objects.has(reference)) this.objects.set(reference, envelope);
    this.crash("after-object");
  }

  async read(reference: string) {
    return this.objects.get(reference) ?? null;
  }

  async decision(operationId: string) {
    return this.decisions.get(operationId) ?? null;
  }

  async admit(header: Header, authorizationId: string) {
    if (this.frozen) throw new Error("HH1 authority frozen");
    const existing = this.decisions.get(header.operationId);
    if (existing) return existing;
    const active = this.active.get(header.operationId);
    const owner = this.scopes.get(authorizationId);
    if (header.epoch !== this.epoch || header.environment !== this.environment || owner !== undefined && owner !== header.operationId ||
        (active ? active.parameters !== header.parametersDigest ||
          ![active.generation, active.generation + 1].includes(header.generation) : header.generation !== 1)) {
      throw new Error("HH1 stale generation or scope");
    }
    this.scopes.set(authorizationId, header.operationId);
    this.active.set(header.operationId, { generation: header.generation, parameters: header.parametersDigest });
    return null;
  }

  async confirm(header: Header, candidateDigest: string, candidate: Candidate, accepted: boolean) {
    if (this.frozen) throw new Error("HH1 authority frozen");
    this.crash("before-confirm");
    const existing = this.decisions.get(header.operationId);
    if (existing) return existing;
    const active = this.active.get(header.operationId);
    if (active?.generation !== header.generation || active.parameters !== header.parametersDigest ||
        this.scopes.get(candidate.request.authorizationId) !== header.operationId) throw new Error("HH1 stale confirmation");
    const stored = this.objects.get(`${header.epoch}/${header.operationId}/${header.generation}`);
    if (stored === undefined || digest(stored) !== candidateDigest ||
        canonical(openCandidate(stored, header, this.encryptionKey)) !== canonical(candidate)) throw new Error("Invalid HH1 confirmation");
    const last = this.chain.at(-1);
    const receipt = this.sign("decision", {
      version: 1, environment: this.environment, epoch: this.epoch, rank: this.chain.length + 1,
      previous: last ? digest(canonical(last.value)) : null, operationId: header.operationId,
      generation: header.generation, candidateDigest, accepted, decidedAt: this.now,
      expiresAt: accepted ? decisionExpiry(candidate, this.now) : null,
    });
    this.chain.push(receipt);
    this.decisions.set(header.operationId, receipt);
    this.crash("after-confirm");
    return receipt;
  }

  async head(challenge: string) {
    const last = this.chain.at(-1);
    return this.sign("head", {
      version: 1, environment: this.environment, epoch: this.epoch, challenge, frozen: this.frozen,
      rank: this.chain.length, digest: last ? digest(canonical(last.value)) : null,
    });
  }

  async at(rank: number) {
    return this.chain[rank - 1] ?? null;
  }
}
