import { generateKeyPairSync, randomBytes, randomUUID, sign, type KeyObject } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { encryptionKeyDigest, Hh1KeyRing, rootSign, type KeyCertificate, type KeyRevocation } from "./hh1-keys";
import { canonical, digest, verifySigned, type Decision, type Head, type Signed } from "./hh1-proof";

// B2.5 — clés de test générées à la volée (CR-5.5) : aucune n'est écrite.
const environment = "isolated";
const ed = () => generateKeyPairSync("ed25519");
const spki = (key: KeyObject) => key.export({ format: "der", type: "spki" }).toString("hex");

function epochKeys(validFrom = "2026-01-01T00:00:00.000Z") {
  const pair = ed();
  const encryptionKey = randomBytes(32);
  const epoch = randomUUID();
  const keyId = `k-${epoch.slice(0, 8)}`;
  const certificate: KeyCertificate = { version: 1, environment, epoch, keyId, publicKey: spki(pair.publicKey), validFrom,
    encryptionKeyDigest: encryptionKeyDigest(encryptionKey) };
  return { ...pair, encryptionKey, epoch, keyId, certificate };
}

function attest<T extends Decision | Head>(domain: "decision" | "head", value: T, key: KeyObject): Signed<T> {
  return { value, signature: sign(null, Buffer.from(`heritage-hh1-v1:${domain}:\n${canonical(value)}`), key).toString("hex") };
}

function decision(epoch: string, rank: number, decidedAt: string, previous: string | null = null): Decision {
  return { version: 1, environment, epoch, rank, previous, operationId: randomUUID(), generation: 1,
    candidateDigest: "c".repeat(64), accepted: true, decidedAt, expiresAt: null };
}

describe("CR-5.1 — rotation par époque : l'historique reste vérifiable", () => {
  it("deux époques, deux clés : chaque chaîne se vérifie avec la clé de son époque, et seulement elle", () => {
    const root = ed();
    const first = epochKeys("2026-01-01T00:00:00.000Z");
    const second = epochKeys("2026-06-01T00:00:00.000Z");
    const ring = new Hh1KeyRing(environment, root.publicKey, [
      rootSign("key-certificate", first.certificate, root.privateKey),
      rootSign("key-certificate", second.certificate, root.privateKey),
    ], [rootSign("key-revocation", { version: 1, environment, keyId: first.keyId, revokedAt: "2026-06-01T00:00:00.000Z",
      reason: "retired" }, root.privateKey)]);
    const old = attest("decision", decision(first.epoch, 1, "2026-03-01T00:00:00.000Z"), first.privateKey);
    const recent = attest("decision", decision(second.epoch, 1, "2026-07-01T00:00:00.000Z"), second.privateKey);
    expect(ring.assertDecision(old).rank).toBe(1);
    expect(ring.assertDecision(recent).rank).toBe(1);
    // La clé rendue est exactement celle qu'attend Hh1Durability (verifySigned existant).
    expect(verifySigned("decision", old, ring.epoch(first.epoch).authorityKey)).toEqual(old.value);
    expect(ring.epoch(second.epoch).keyId).toBe(second.keyId);
    // Une décision de l'époque 2 signée par la clé de l'époque 1 est rejetée.
    expect(() => ring.assertDecision(attest("decision", decision(second.epoch, 2, "2026-07-02T00:00:00.000Z"), first.privateKey)))
      .toThrow("Invalid HH1 attestation");
  });
});

describe("CR-5.2 — retrait : rejet à partir de revokedAt, acceptation avant", () => {
  const root = ed();
  const keys = epochKeys();
  const revokedAt = "2026-05-01T00:00:00.000Z";
  const ring = new Hh1KeyRing(environment, root.publicKey, [rootSign("key-certificate", keys.certificate, root.privateKey)],
    [rootSign("key-revocation", { version: 1, environment, keyId: keys.keyId, revokedAt, reason: "retired" }, root.privateKey)]);

  it("décisions avant, à et après la révocation", () => {
    expect(() => ring.assertDecision(attest("decision", decision(keys.epoch, 1, "2026-04-30T23:59:59.999Z"), keys.privateKey)))
      .not.toThrow();
    expect(() => ring.assertDecision(attest("decision", decision(keys.epoch, 2, revokedAt), keys.privateKey)))
      .toThrow("after key retirement");
    expect(() => ring.assertDecision(attest("decision", decision(keys.epoch, 3, "2026-09-01T00:00:00.000Z"), keys.privateKey)))
      .toThrow("after key retirement");
  });

  it("décision antérieure à la validité de la clé : rejet", () => {
    expect(() => ring.assertDecision(attest("decision", decision(keys.epoch, 1, "2025-12-31T23:59:59.999Z"), keys.privateKey)))
      .toThrow("before key validity");
  });

  it("tête : jugée à l'horloge du vérifieur, rejetée après la révocation", () => {
    const head: Head = { version: 1, environment, epoch: keys.epoch, challenge: randomUUID(), frozen: true, rank: 1, digest: null };
    const signed = attest("head", head, keys.privateKey);
    expect(ring.assertHead(signed, "2026-04-01T00:00:00.000Z")).toEqual(head);
    expect(() => ring.assertHead(signed, revokedAt)).toThrow("after key revocation");
  });
});

describe("Exigence 6 — antidatage et compromission", () => {
  const root = ed();
  const keys = epochKeys();
  const chain: Signed<Decision>[] = [];
  let previous: string | null = null;
  for (let rank = 1; rank <= 3; rank++) {
    const entry = attest("decision", decision(keys.epoch, rank, `2026-02-0${rank}T00:00:00.000Z`, previous), keys.privateKey);
    previous = digest(canonical(entry.value));
    chain.push(entry);
  }
  const cut = { rank: 2, digest: digest(canonical(chain[1].value)) };
  const ring = new Hh1KeyRing(environment, root.publicKey, [rootSign("key-certificate", keys.certificate, root.privateKey)],
    [rootSign("key-revocation", { version: 1, environment, keyId: keys.keyId, revokedAt: "2026-08-01T00:00:00.000Z",
      reason: "compromise", trustedCut: cut }, root.privateKey)]);

  it("une décision antidatée au-delà de la coupe est rejetée, bien que sa date précède la révocation", () => {
    const forged = attest("decision", decision(keys.epoch, 3, "2026-01-15T00:00:00.000Z", cut.digest), keys.privateKey);
    expect(() => ring.assertDecision(forged)).toThrow("beyond the trusted cut");
    expect(() => ring.assertDecision(chain[2])).toThrow("beyond the trusted cut");
  });

  it("les décisions de la coupe restent vérifiables, et la coupe est confrontable à la chaîne", () => {
    expect(ring.assertDecision(chain[0]).rank).toBe(1);
    expect(ring.assertDecision(chain[1]).rank).toBe(2);
    expect(ring.trustedCut(keys.epoch)).toEqual(cut);
    expect(digest(canonical(chain[cut.rank - 1].value))).toBe(cut.digest);
  });

  it("une révocation pour compromission sans coupe valide est refusée à la construction", () => {
    for (const trustedCut of [undefined, { rank: -1, digest: null }, { rank: 2, digest: null }, { rank: 0, digest: "a".repeat(64) }]) {
      const revocation = { version: 1, environment, keyId: keys.keyId, revokedAt: "2026-08-01T00:00:00.000Z",
        reason: "compromise", ...(trustedCut ? { trustedCut } : {}) } as KeyRevocation;
      expect(() => new Hh1KeyRing(environment, root.publicKey, [rootSign("key-certificate", keys.certificate, root.privateKey)],
        [rootSign("key-revocation", revocation, root.privateKey)])).toThrow("trusted cut");
    }
  });
});

describe("CR-5.3 — clé non certifiée, autre racine, autre époque : rejet", () => {
  it("époque sans certificat", () => {
    const root = ed();
    const keys = epochKeys();
    const ring = new Hh1KeyRing(environment, root.publicKey, [rootSign("key-certificate", keys.certificate, root.privateKey)]);
    const stranger = epochKeys();
    expect(() => ring.assertDecision(attest("decision", decision(stranger.epoch, 1, "2026-02-01T00:00:00.000Z"), stranger.privateKey)))
      .toThrow("epoch not certified");
  });

  it("certificat signé par une autre racine : le trousseau entier est refusé (fail-closed)", () => {
    const root = ed();
    const other = ed();
    const keys = epochKeys();
    expect(() => new Hh1KeyRing(environment, root.publicKey, [rootSign("key-certificate", keys.certificate, other.privateKey)]))
      .toThrow("not signed by the root");
  });

  it("pièce altérée, autre environnement, doublons, révocation orpheline", () => {
    const root = ed();
    const keys = epochKeys();
    const signed = rootSign("key-certificate", keys.certificate, root.privateKey);
    const tampered = { ...signed, value: { ...signed.value, validFrom: "2020-01-01T00:00:00.000Z" } };
    expect(() => new Hh1KeyRing(environment, root.publicKey, [tampered])).toThrow("not signed by the root");
    expect(() => new Hh1KeyRing("production", root.publicKey, [signed])).toThrow("certificate malformed");
    const twin = epochKeys();
    expect(() => new Hh1KeyRing(environment, root.publicKey, [signed,
      rootSign("key-certificate", { ...twin.certificate, epoch: keys.epoch }, root.privateKey)])).toThrow("two certificates");
    expect(() => new Hh1KeyRing(environment, root.publicKey, [signed,
      rootSign("key-certificate", { ...twin.certificate, keyId: keys.keyId }, root.privateKey)])).toThrow("keyId reused");
    expect(() => new Hh1KeyRing(environment, root.publicKey, [signed], [rootSign("key-revocation",
      { version: 1, environment, keyId: "k-inconnue", revokedAt: "2026-05-01T00:00:00.000Z", reason: "retired" }, root.privateKey)]))
      .toThrow("uncertified key");
    expect(() => new Hh1KeyRing(environment, root.privateKey, [signed])).toThrow("root must be an Ed25519 public key");
  });

  it("décision d'un autre environnement : rejet", () => {
    const root = ed();
    const keys = epochKeys();
    const ring = new Hh1KeyRing(environment, root.publicKey, [rootSign("key-certificate", keys.certificate, root.privateKey)]);
    const foreign = { ...decision(keys.epoch, 1, "2026-02-01T00:00:00.000Z"), environment: "production" };
    expect(() => ring.assertDecision(attest("decision", foreign, keys.privateKey))).toThrow("another environment");
  });

  it("K_enc présentée différente de la K_enc certifiée : rejet", () => {
    const root = ed();
    const keys = epochKeys();
    const ring = new Hh1KeyRing(environment, root.publicKey, [rootSign("key-certificate", keys.certificate, root.privateKey)]);
    expect(() => ring.assertEncryptionKey(keys.epoch, keys.encryptionKey)).not.toThrow();
    expect(() => ring.assertEncryptionKey(keys.epoch, randomBytes(32))).toThrow("encryption key mismatch");
  });
});

describe("CR-5.5 — aucune clé privée dans le dépôt", () => {
  it("aucun fichier HH1 ni de configuration ne contient de clé privée", () => {
    const root = join(import.meta.dirname, "..", "..");
    const walk = (path: string): string[] => {
      const stats = statSync(path, { throwIfNoEntry: false });
      if (!stats) return [];
      if (stats.isFile()) return [path];
      return readdirSync(path).flatMap((name) => walk(join(path, name)));
    };
    const files = [...walk(join(root, "lib", "entitlement")), ...walk(join(root, "lib", "blobs")), ...walk(join(root, "config"))];
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) expect(readFileSync(file, "utf8"), file).not.toMatch(/BEGIN [A-Z ]*PRIVATE KEY/);
  });

  it("le trousseau ne détient que des clés publiques", () => {
    const root = ed();
    const keys = epochKeys();
    const ring = new Hh1KeyRing(environment, root.publicKey, [rootSign("key-certificate", keys.certificate, root.privateKey)]);
    expect(ring.epoch(keys.epoch).authorityKey.type).toBe("public");
  });
});
