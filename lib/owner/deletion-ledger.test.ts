import { generateKeyPairSync, randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { deletionDigest, deletionKey, emptyDeletionDigest, openDeletionReceipt, registerNextDeletion,
  sealDeletionReceipt, signDeletionEvidence, verifyDeletionRestore, type DeletionReceipt } from "./deletion-ledger";
import { heritageTrafficAllowed } from "./deletion-recovery-gate";

const epoch = "82e76043-64c1-4909-b6d1-97d9c0f6f313";
const incident = "e5067dfb-7283-4f20-ae01-fa8fc8698834";
const key = randomBytes(32);
const { publicKey, privateKey } = generateKeyPairSync("ed25519", {
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
const first: DeletionReceipt = {
  id: "87abbc00-d835-4e02-b1ae-14ba02eb8dd9",
  memorialId: "40fd09c8-1c3e-4461-ba29-30278ca28909",
  slug: "hommage-exemple",
  deletedAt: "2026-01-01T14:00:00.123456+00:00",
  rank: 1,
  previousDigest: emptyDeletionDigest,
  videoRefs: [{ id: "33cb3596-e3e8-4870-99a6-66bb5d86daba", upload: "fixture-upload", asset: null }],
};

function fixture() {
  let envelope: string | null = null;
  let completed = false;
  const objects = new Map<number, string>();
  return {
    objects,
    repository: {
      claim: vi.fn(async () => completed ? null : { ...first, envelope }),
      seal: vi.fn(async (_id: string, value: string) => envelope ??= value),
      finish: vi.fn(async () => { completed = true; return true; }),
    },
    register: {
      add: vi.fn(async (_epoch: string, rank: number, value: string) => {
        if (!objects.has(rank)) objects.set(rank, value);
      }),
      read: vi.fn(async (_epoch: string, rank: number) => objects.get(rank) ?? null),
    },
  };
}

describe("journal des suppressions", () => {
  it("authentifie le contexte, conserve la date exacte et refuse une autre clé", () => {
    const envelope = sealDeletionReceipt(key, epoch, first);
    expect(openDeletionReceipt(key, epoch, 1, envelope)).toEqual(first);
    expect(() => openDeletionReceipt(key, incident, 1, envelope)).toThrow();
    expect(() => openDeletionReceipt(key, epoch, 2, envelope)).toThrow();
    expect(() => openDeletionReceipt(randomBytes(32), epoch, 1, envelope)).toThrow();
    expect(() => deletionKey(undefined)).toThrow();
    expect(envelope).not.toContain(first.slug);
  });

  it("finalise une fermeture uniquement après relecture forte", async () => {
    const f = fixture();
    f.register.read.mockResolvedValueOnce(null);
    await expect(registerNextDeletion(f.repository, f.register, epoch, key)).rejects.toThrow("unverified");
    expect(f.repository.finish).not.toHaveBeenCalled();
    await expect(registerNextDeletion(f.repository, f.register, epoch, key)).resolves.toBe(first.id);
    expect(f.repository.finish).toHaveBeenCalledOnce();
  });

  it("deux tentatives concurrentes scellent les mêmes octets et ne créent qu’un objet", async () => {
    const f = fixture();
    expect(await Promise.all([registerNextDeletion(f.repository, f.register, epoch, key),
      registerNextDeletion(f.repository, f.register, epoch, key)])).toEqual([first.id, first.id]);
    expect(f.objects.size).toBe(1);
    expect(f.register.add.mock.calls[0][2]).toBe(f.register.add.mock.calls[1][2]);
  });

  it("reprend avant inscription et après une réponse perdue avec le même reçu", async () => {
    const f = fixture();
    f.register.add.mockRejectedValueOnce(new Error("interrupted before write"));
    f.register.add.mockImplementationOnce(async (_epoch, rank, value) => {
      f.objects.set(rank, value);
      throw new Error("response lost after write");
    });
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(registerNextDeletion(f.repository, f.register, epoch, key)).rejects.toThrow();
      expect(f.repository.finish).not.toHaveBeenCalled();
    }
    await expect(registerNextDeletion(f.repository, f.register, epoch, key)).resolves.toBe(first.id);
    expect(f.repository.seal).toHaveBeenCalledOnce();
    expect(new Set(f.register.add.mock.calls.map((call) => call[2])).size).toBe(1);
  });

  it("refuse un reçu divergent et laisse l'opération en attente lors d'une indisponibilité", async () => {
    const f = fixture();
    f.objects.set(1, sealDeletionReceipt(key, epoch, { ...first, slug: "autre-hommage" }));
    await expect(registerNextDeletion(f.repository, f.register, epoch, key)).rejects.toThrow("unverified");
    f.register.read.mockRejectedValueOnce(new Error("register unavailable"));
    await expect(registerNextDeletion(f.repository, f.register, epoch, key)).rejects.toThrow("unavailable");
    expect(f.repository.finish).not.toHaveBeenCalled();
  });
});

describe("restauration et verrou", () => {
  function restoreFixture() {
    const f = fixture();
    const firstEnvelope = sealDeletionReceipt(key, epoch, first);
    const secondEnvelope = sealDeletionReceipt(key, epoch, {
      ...first, id: incident, memorialId: epoch, rank: 2, previousDigest: deletionDigest(firstEnvelope),
    });
    f.objects.set(1, firstEnvelope);
    f.objects.set(2, secondEnvelope);
    return { ...f, token: signDeletionEvidence(privateKey, "cut", { epoch, incident, rank: 2, digest: deletionDigest(secondEnvelope) }) };
  }

  it("vérifie la restauration planifiée à la borne signée et refuse une inscription au-delà", async () => {
    const f = restoreFixture();
    const complete = await verifyDeletionRestore(f.register, key, publicKey, f.token, incident);
    expect(complete.receipts).toHaveLength(2);
    expect(complete.receipts[0].deletedAt).toBe(first.deletedAt);
    f.objects.set(3, "unexpected");
    await expect(verifyDeletionRestore(f.register, key, publicKey, f.token, incident)).rejects.toThrow("differs");
  });

  it.each([1, 2])("refuse le rang %s manquant, même si le préfixe restant est cohérent", async (rank) => {
    const f = restoreFixture();
    f.objects.delete(rank);
    await expect(verifyDeletionRestore(f.register, key, publicKey, f.token, incident)).rejects.toThrow("Missing");
  });

  it("refuse une chaîne divergente malgré des reçus individuellement authentiques", async () => {
    const f = restoreFixture();
    f.objects.set(1, sealDeletionReceipt(key, epoch, { ...first, slug: "autre" }));
    await expect(verifyDeletionRestore(f.register, key, publicKey, f.token, incident)).rejects.toThrow("Broken");
  });

  it("reste verrouillé après la perte de la source, malgré les reçus encore présents", async () => {
    const f = restoreFixture();
    await expect(verifyDeletionRestore(f.register, key, publicKey, undefined, incident)).rejects.toThrow("cut unavailable");
    expect(f.register.read).not.toHaveBeenCalled();
    expect(heritageTrafficAllowed({ NODE_ENV: "production" })).toBe(false);
  });

  it("refuse une borne déduite de la sauvegarde et une borne signée d'un autre incident", async () => {
    const f = restoreFixture();
    const untrusted = Buffer.from(JSON.stringify({ epoch, incident, rank: 2, digest: deletionDigest(f.objects.get(2)!) })).toString("base64url");
    await expect(verifyDeletionRestore(f.register, key, publicKey, untrusted, incident)).rejects.toThrow("Unverified");
    await expect(verifyDeletionRestore(f.register, key, publicKey, f.token, epoch)).rejects.toThrow("Invalid independent");
    expect(f.register.read).not.toHaveBeenCalled();
  });

  it("exige un permis distinct, signé et lié à l'incident et à la cible", () => {
    const target = "https://fixture.supabase.co";
    const env = { NODE_ENV: "production", HERITAGE_RECOVERY_INCIDENT: incident,
      HERITAGE_RECOVERY_OPERATOR_PUBLIC_KEY: publicKey, NEXT_PUBLIC_SUPABASE_URL: target } as const;
    const payload = { target, incident, digest: emptyDeletionDigest, rank: 0, verifiedAt: "2026-01-01T18:00:00Z" };
    const release = signDeletionEvidence(privateKey, "release", payload);
    expect(heritageTrafficAllowed(env)).toBe(false);
    expect(heritageTrafficAllowed({ ...env, HERITAGE_RECOVERY_RELEASE: release })).toBe(true);
    const [payloadBytes, signature] = release.split(".");
    const tampered = `${payloadBytes}.${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;
    expect(heritageTrafficAllowed({ ...env, HERITAGE_RECOVERY_RELEASE: tampered })).toBe(false);
    expect(heritageTrafficAllowed({ ...env, HERITAGE_RECOVERY_RELEASE: release, HERITAGE_RECOVERY_OPERATOR_PUBLIC_KEY: undefined })).toBe(false);
    expect(heritageTrafficAllowed({ ...env, HERITAGE_RECOVERY_RELEASE: release, NEXT_PUBLIC_SUPABASE_URL: undefined })).toBe(false);
    expect(heritageTrafficAllowed({ ...env, HERITAGE_RECOVERY_RELEASE: release, HERITAGE_RECOVERY_INCIDENT: epoch })).toBe(false);
    expect(heritageTrafficAllowed({ ...env, HERITAGE_RECOVERY_RELEASE: release, NEXT_PUBLIC_SUPABASE_URL: "https://another.supabase.co" })).toBe(false);
    expect(heritageTrafficAllowed({ ...env, HERITAGE_RECOVERY_RELEASE: signDeletionEvidence(privateKey, "cut", payload) })).toBe(false);
  });
});
