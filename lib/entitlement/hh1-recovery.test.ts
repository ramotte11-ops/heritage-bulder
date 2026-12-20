import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { encryptionKeyDigest } from "./hh1-keys";
import { assertSeparated, combineParts, splitSecret, type RecoveryPlacement } from "./hh1-recovery";

// Finalisation vague 4 — arbitrage PO n° 5 : moyens de récupération
// institutionnels, en deux parts placées dans des domaines de compromission
// disjoints, sans dépositaire humain.

const supabase: RecoveryPlacement = { location: "supabase-b:role-hh1-recovery",
  compromiseDomains: ["supabase-org", "supabase-project-b", "role-hh1-recovery"] };
const netlify: RecoveryPlacement = { location: "netlify-dedicated:secret-hh1-recovery",
  compromiseDomains: ["netlify-team", "netlify-project-dedicated"] };
const netlifyApp: RecoveryPlacement = { location: "netlify-app:secret-hh1-recovery",
  compromiseDomains: ["netlify-team", "netlify-project-app", "supabase-project-b"] };

describe("Arbitrage 5 — parts de secours", () => {
  const epoch = randomUUID();

  it("partage puis reconstitution : le séquestre K_enc est retrouvé et lié à l'empreinte du certificat d'époque", () => {
    const encryptionKey = randomBytes(32);
    const [a, b] = splitSecret(encryptionKey, { purpose: "encryption-escrow", environment: "isolated", epoch, placements: [supabase, netlify] });
    expect(a.secretDigest).toBe(encryptionKeyDigest(encryptionKey));
    expect(combineParts(a, b, encryptionKeyDigest(encryptionKey)).equals(encryptionKey)).toBe(true);
    expect(combineParts(b, a, encryptionKeyDigest(encryptionKey)).equals(encryptionKey)).toBe(true);
  });

  it("une part seule ne révèle rien : deux partages du même secret donnent des parts indépendantes et uniformes", () => {
    const secret = Buffer.alloc(32, 7);
    const first = splitSecret(secret, { purpose: "revocation-root", environment: "isolated", epoch: null, placements: [supabase, netlify] });
    const second = splitSecret(secret, { purpose: "revocation-root", environment: "isolated", epoch: null, placements: [supabase, netlify] });
    for (const index of [0, 1] as const) {
      expect(first[index].share).not.toBe(second[index].share);
      expect(first[index].share).not.toContain(secret.toString("hex"));
    }
    // Un octet du secret ne se lit dans aucune part : 32 octets 0x07 → aucune part constante.
    expect(new Set(Buffer.from(first[0].share, "hex")).size).toBeGreaterThan(1);
    expect(new Set(Buffer.from(first[1].share, "hex")).size).toBeGreaterThan(1);
  });

  it("deux parts dans un même domaine de compromission : partage REFUSÉ, même pour satisfaire l'autonomie", () => {
    // Même équipe Netlify ; et le projet applicatif détient aussi l'accès de service à Supabase B.
    expect(() => assertSeparated(netlify, netlifyApp)).toThrow("netlify-team");
    expect(() => assertSeparated(supabase, netlifyApp)).toThrow("supabase-project-b");
    expect(() => assertSeparated(supabase, supabase)).toThrow("two distinct locations");
    expect(() => assertSeparated(supabase, { location: "x", compromiseDomains: [] })).toThrow("declared");
    expect(() => splitSecret(randomBytes(32), { purpose: "revocation-root", environment: "isolated", epoch: null,
      placements: [netlify, netlifyApp] })).toThrow("share a compromise domain");
  });

  it("reconstitution refusée : part altérée, parts de deux partages, deux fois la même part, empreinte attendue différente", () => {
    const secret = randomBytes(32);
    const expected = encryptionKeyDigest(secret);
    const [a, b] = splitSecret(secret, { purpose: "encryption-escrow", environment: "isolated", epoch, placements: [supabase, netlify] });
    const [, other] = splitSecret(secret, { purpose: "encryption-escrow", environment: "isolated", epoch, placements: [supabase, netlify] });
    const flipped = { ...b, share: (b.share[0] === "0" ? "1" : "0") + b.share.slice(1) };
    expect(() => combineParts(a, flipped, expected)).toThrow("does not match");
    expect(() => combineParts(a, other, expected)).toThrow("different splits");
    expect(() => combineParts(a, a, expected)).toThrow();
    expect(() => combineParts(a, b, encryptionKeyDigest(randomBytes(32)))).toThrow("does not match");
    expect(() => combineParts({ ...a, location: b.location }, b, expected)).toThrow("declared locations");
  });

  it("forme : un séquestre nomme son époque, une racine n'en nomme pas ; secret trop court refusé", () => {
    expect(() => splitSecret(randomBytes(32), { purpose: "encryption-escrow", environment: "isolated", epoch: null, placements: [supabase, netlify] }))
      .toThrow("names its epoch");
    expect(() => splitSecret(randomBytes(32), { purpose: "revocation-root", environment: "isolated", epoch, placements: [supabase, netlify] }))
      .toThrow("names its epoch");
    expect(() => splitSecret(randomBytes(16), { purpose: "revocation-root", environment: "isolated", epoch: null, placements: [supabase, netlify] }))
      .toThrow("too short");
  });
});
