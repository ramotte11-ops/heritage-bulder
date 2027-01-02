import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { identityFromSeed, newIdentity, open, parseIdentity, parseRecipient, seal, Opener } from "./age";

const SIZES = [0, 1, 65535, 65536, 65537, 131072, 300_001];

describe("chiffrement des sauvegardes (format age v1)", () => {
  it("relit un vecteur public, écrit par un autre outil que celui-ci", () => {
    // Fichier créé par l'outil officiel `age` 1.1.1 : reprise possible sans HERITAGE, et inversement.
    const identity = identityFromSeed(Buffer.alloc(32, 7)); // clé d'essai, publique par construction
    expect(open(Buffer.from("YWdlLWVuY3J5cHRpb24ub3JnL3YxCi0+IFgyNTUxOSBtOFNrNHhqeldpblk0a3QyQmtZbXZFT0NUa2FxOHd3SUZxUHV6Q08zWkM0CjRUTUZ3UXYrUU45TUUwQzl0Q0RsTXFmUVBiVDZHS3ZQNlV2TThKWjZMZGMKLS0tIG9uZ0ordTZZc2FnMXVtdUdTZjE2Ri9GVFdsdDhPYjBpVE5mdXlQaEZRZUEKdoB4UaLfAGvGavxokTogc+sADQOSyks9bBRODqRKcnZjEoACqZy/kEh1vmkfaMrs/VGx2dxuRFzvW6nlvlRjuyRUTyf/NzQ=", "base64"), [identity]).toString()).toBe("HERITAGE, relu par l'outil public age.\n");
  });

  it.each(SIZES)("rend %i octets à l'identique, avec l'une ou l'autre des clés", (size) => {
    const [po, trusted, other] = [newIdentity(), newIdentity(), newIdentity()];
    const clear = randomBytes(size);
    const sealed = seal(clear, [po, trusted].map((k) => parseRecipient(k.recipient)));
    for (const key of [po, trusted]) expect(open(sealed, [parseIdentity(key.secret)]).equals(clear)).toBe(true);
    expect(() => open(sealed, [parseIdentity(other.secret)])).toThrow("n'ouvre pas");
  });

  it("refuse toute altération, même d'un seul bit, et toute coupure", () => {
    const key = newIdentity();
    const sealed = seal(randomBytes(200_000), [parseRecipient(key.recipient)]);
    const identities = [parseIdentity(key.secret)];
    for (const at of [0, 30, 120, 190, 210, 70_000, sealed.length - 1]) {
      const bad = Buffer.from(sealed);
      bad[at] ^= 1;
      expect(() => open(bad, identities), `octet ${at}`).toThrow("sauvegarde :");
    }
    for (const length of [0, 100, 200, 65_536, sealed.length - 1, sealed.length - 65_552]) {
      expect(() => open(sealed.subarray(0, length), identities), `coupé à ${length}`).toThrow("sauvegarde :");
    }
  });

  it("lit un flux découpé n'importe comment", () => {
    const key = newIdentity();
    const clear = randomBytes(150_000);
    const sealed = seal(clear, [parseRecipient(key.recipient)]);
    const opener = new Opener([parseIdentity(key.secret)]);
    const out: Buffer[] = [];
    for (let at = 0; at < sealed.length; at += 997) out.push(opener.update(sealed.subarray(at, at + 997)));
    expect(Buffer.concat([...out, opener.final()]).equals(clear)).toBe(true);
  });

  it("refuse une clé mal recopiée", () => {
    const { recipient, secret } = newIdentity();
    const typo = (text: string) => text.slice(0, 20) + (text[20] === "q" ? "p" : text[20] === "Q" ? "P" : text === text.toUpperCase() ? "Q" : "q") + text.slice(21);
    expect(() => parseRecipient(typo(recipient))).toThrow("illisible");
    expect(() => parseIdentity(typo(secret))).toThrow("illisible");
    expect(() => parseRecipient(secret)).toThrow("illisible");
  });
});
