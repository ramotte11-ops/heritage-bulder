// COR-03 — Chiffrement des sauvegardes au format public « age » v1
// (https://age-encryption.org/v1), avec les seules primitives de node:crypto.
//
// Pourquoi ce format : asymétrique (la machine qui sauvegarde ne détient que
// des clés PUBLIQUES, elle ne peut pas relire les fichiers des familles), un
// même fichier peut être ouvert par plusieurs clés, et l'outil officiel `age`
// le relit sans HERITAGE, dans dix ans comme aujourd'hui. L'interopérabilité
// dans les deux sens est vérifiée par age.test.ts.
import { createCipheriv, createDecipheriv, createHash, createHmac, createPrivateKey, createPublicKey, diffieHellman,
  generateKeyPairSync, hkdfSync, randomBytes, timingSafeEqual, type KeyObject } from "node:crypto";

const VERSION = "age-encryption.org/v1";
const CHUNK = 64 * 1024;
const TAG = 16;
const EMPTY = Buffer.alloc(0);
const MAX_HEADER = 16 * 1024;

// — Clés : écriture bech32 (BIP 173), celle de l'outil officiel ————————————
const ALPHABET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

function polymod(values: readonly number[]): number {
  let check = 1;
  for (const value of values) {
    const top = check >>> 25;
    check = ((check & 0x1ffffff) << 5) ^ value;
    [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3].forEach((g, i) => { if ((top >>> i) & 1) check ^= g; });
  }
  return check >>> 0;
}
const expand = (prefix: string) => [...[...prefix].map((c) => c.charCodeAt(0) >> 5), 0, ...[...prefix].map((c) => c.charCodeAt(0) & 31)];

function regroup(data: Iterable<number>, from: number, to: number, pad: boolean): number[] {
  let acc = 0, bits = 0;
  const out: number[] = [];
  for (const value of data) {
    acc = ((acc << from) | value) & 0xfff;
    bits += from;
    while (bits >= to) { bits -= to; out.push((acc >> bits) & ((1 << to) - 1)); }
  }
  if (pad && bits > 0) out.push((acc << (to - bits)) & ((1 << to) - 1));
  else if (!pad && (bits >= from || (acc & ((1 << bits) - 1)) !== 0)) throw new Error("sauvegarde : clé illisible");
  return out;
}

function bech32(prefix: string, raw: Uint8Array): string {
  const data = regroup(raw, 8, 5, true);
  const check = polymod([...expand(prefix), ...data, 0, 0, 0, 0, 0, 0]) ^ 1;
  return `${prefix}1${[...data, ...Array.from({ length: 6 }, (_, i) => (check >>> (5 * (5 - i))) & 31)].map((v) => ALPHABET[v]).join("")}`;
}

function unbech32(prefix: string, text: string): Buffer {
  const lower = text.toLowerCase();
  const data = lower.startsWith(`${prefix}1`) ? [...lower.slice(prefix.length + 1)].map((c) => ALPHABET.indexOf(c)) : [];
  if (data.length < 7 || data.includes(-1) || (text !== lower && text !== text.toUpperCase())
    || polymod([...expand(prefix), ...data]) !== 1) throw new Error("sauvegarde : clé illisible");
  const raw = Buffer.from(regroup(data.slice(0, -6), 5, 8, false));
  if (raw.length !== 32) throw new Error("sauvegarde : clé illisible");
  return raw;
}

const SPKI = Buffer.from("302a300506032b656e032100", "hex");
const PKCS8 = Buffer.from("302e020100300506032b656e04220420", "hex");
const publicKey = (raw: Buffer) => createPublicKey({ key: Buffer.concat([SPKI, raw]), format: "der", type: "spki" });
const privateKey = (raw: Buffer) => createPrivateKey({ key: Buffer.concat([PKCS8, raw]), format: "der", type: "pkcs8" });
const rawPublic = (key: KeyObject) => (key.type === "private" ? createPublicKey(key) : key).export({ format: "der", type: "spki" }).subarray(-32);

/** Clé publique `age1…` : permet d'écrire, jamais de relire. */
export type Recipient = { readonly raw: Buffer; readonly key: KeyObject };
/** Clé privée `AGE-SECRET-KEY-1…` : permet de relire. */
export type Identity = { readonly key: KeyObject; readonly recipient: string };

export function parseRecipient(text: string): Recipient {
  const raw = unbech32("age", text.trim());
  return { raw, key: publicKey(raw) };
}
export function identityFromSeed(seed: Buffer): Identity {
  if (seed.length !== 32) throw new Error("sauvegarde : clé illisible");
  const key = privateKey(seed);
  return { key, recipient: bech32("age", rawPublic(key)) };
}
export const parseIdentity = (text: string): Identity => identityFromSeed(unbech32("age-secret-key-", text.trim()));

/** Forme écrite d'une clé secrète (fiche de récupération, clé de lecture des listes). */
export const secretText = (identity: Identity): string =>
  bech32("age-secret-key-", identity.key.export({ format: "der", type: "pkcs8" }).subarray(-32)).toUpperCase();

/** Nouvelle paire : la partie secrète ne quitte pas le poste qui l'a créée. */
export function newIdentity(): { secret: string; recipient: string } {
  const key = generateKeyPairSync("x25519").privateKey;
  const recipient = bech32("age", rawPublic(key));
  return { secret: secretText({ key, recipient }), recipient };
}

// — En-tête ———————————————————————————————————————————————————————————————
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64").replace(/=+$/, "");
const hkdf = (ikm: Uint8Array, salt: Uint8Array, info: string) => Buffer.from(hkdfSync("sha256", ikm, salt, info, 32));
const headerMac = (fileKey: Buffer, header: string) => createHmac("sha256", hkdf(fileKey, EMPTY, "header")).update(header).digest();

function wrapKey(shared: Buffer, share: Buffer, recipient: Buffer): Buffer {
  return hkdf(shared, Buffer.concat([share, recipient]), `${VERSION}/X25519`);
}

function stanza(fileKey: Buffer, recipient: Recipient): string {
  const ephemeral = generateKeyPairSync("x25519");
  const share = rawPublic(ephemeral.publicKey);
  const wrap = wrapKey(diffieHellman({ privateKey: ephemeral.privateKey, publicKey: recipient.key }), share, recipient.raw);
  const cipher = createCipheriv("chacha20-poly1305", wrap, Buffer.alloc(12), { authTagLength: TAG });
  return `-> X25519 ${b64(share)}\n${b64(Buffer.concat([cipher.update(fileKey), cipher.final(), cipher.getAuthTag()]))}\n`;
}

/** Compteur de blocs : onze octets, puis le drapeau « dernier bloc » (une troncature se voit). */
function nonce(counter: number, last: boolean): Buffer {
  const out = Buffer.alloc(12);
  out.writeBigUInt64BE(BigInt(counter), 3);
  out[11] = last ? 1 : 0;
  return out;
}

/** Scelle un flux. `update` puis `final` : rien n'est gardé en mémoire au-delà d'un bloc de 64 Kio. */
export class Sealer {
  readonly #key: Buffer;
  #pending: Buffer = EMPTY;
  #head: Buffer | null;
  #counter = 0;

  constructor(recipients: readonly Recipient[]) {
    if (recipients.length === 0) throw new Error("sauvegarde : aucune clé publique de sauvegarde");
    const fileKey = randomBytes(16);
    const header = `${VERSION}\n${recipients.map((r) => stanza(fileKey, r)).join("")}---`;
    const salt = randomBytes(16);
    this.#head = Buffer.concat([Buffer.from(`${header} ${b64(headerMac(fileKey, header))}\n`), salt]);
    this.#key = hkdf(fileKey, salt, "payload");
  }

  #chunk(clear: Buffer, last: boolean): Buffer[] {
    const cipher = createCipheriv("chacha20-poly1305", this.#key, nonce(this.#counter++, last), { authTagLength: TAG });
    return [cipher.update(clear), cipher.final(), cipher.getAuthTag()];
  }
  #start(): Buffer[] {
    const head = this.#head;
    this.#head = null;
    return head ? [head] : [];
  }
  update(data: Uint8Array): Buffer {
    const out = this.#start();
    let pending = this.#pending.length ? Buffer.concat([this.#pending, data]) : Buffer.from(data);
    // Le dernier bloc porte un drapeau : un bloc plein attend de savoir s'il est suivi.
    for (; pending.length > CHUNK; pending = pending.subarray(CHUNK)) out.push(...this.#chunk(pending.subarray(0, CHUNK), false));
    this.#pending = Buffer.from(pending);
    return Buffer.concat(out);
  }
  final(): Buffer {
    return Buffer.concat([...this.#start(), ...this.#chunk(this.#pending, true)]);
  }
}

/** Ouvre un flux scellé. Une modification, une coupure ou une mauvaise clé lèvent une erreur. */
export class Opener {
  readonly #identities: readonly Identity[];
  #key: Buffer | null = null;
  #pending: Buffer = EMPTY;
  #counter = 0;

  constructor(identities: readonly Identity[]) {
    this.#identities = identities;
  }

  #readHeader(): boolean {
    const end = this.#pending.indexOf("\n--- ");
    const line = end < 0 ? -1 : this.#pending.indexOf("\n", end + 5);
    if (line < 0) {
      if (this.#pending.length > MAX_HEADER) throw new Error("sauvegarde : fichier chiffré illisible");
      return false;
    }
    if (this.#pending.length < line + 1 + 16) return false;
    const header = this.#pending.subarray(0, end + 4).toString("latin1");
    const mac = this.#pending.subarray(end + 5, line).toString("latin1");
    if (!header.startsWith(`${VERSION}\n`)) throw new Error("sauvegarde : fichier chiffré illisible");
    let fileKey: Buffer | null = null;
    for (const [, share, body] of header.matchAll(/^-> X25519 ([A-Za-z0-9+/]{43})\n([A-Za-z0-9+/]{43})$/gm)) {
      for (const identity of this.#identities) fileKey ??= unwrap(identity, Buffer.from(share, "base64"), Buffer.from(body, "base64"));
    }
    if (!fileKey) throw new Error("sauvegarde : cette clé n'ouvre pas ce fichier");
    const given = Buffer.from(mac, "base64");
    const expected = headerMac(fileKey, header);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new Error("sauvegarde : fichier chiffré altéré");
    this.#key = hkdf(fileKey, this.#pending.subarray(line + 1, line + 17), "payload");
    this.#pending = Buffer.from(this.#pending.subarray(line + 17));
    return true;
  }
  #chunk(sealed: Buffer, last: boolean): Buffer {
    if (sealed.length < TAG || (last && sealed.length === TAG && this.#counter > 0)) throw new Error("sauvegarde : fichier chiffré tronqué");
    try {
      const open = createDecipheriv("chacha20-poly1305", this.#key as Buffer, nonce(this.#counter++, last), { authTagLength: TAG });
      open.setAuthTag(sealed.subarray(-TAG));
      return Buffer.concat([open.update(sealed.subarray(0, -TAG)), open.final()]);
    } catch {
      throw new Error("sauvegarde : fichier chiffré altéré ou tronqué");
    }
  }
  update(data: Uint8Array): Buffer {
    this.#pending = this.#pending.length ? Buffer.concat([this.#pending, data]) : Buffer.from(data);
    if (!this.#key && !this.#readHeader()) return EMPTY;
    const out: Buffer[] = [];
    while (this.#pending.length > CHUNK + TAG) {
      out.push(this.#chunk(this.#pending.subarray(0, CHUNK + TAG), false));
      this.#pending = this.#pending.subarray(CHUNK + TAG);
    }
    return Buffer.concat(out);
  }
  final(): Buffer {
    if (!this.#key) throw new Error("sauvegarde : fichier chiffré illisible");
    return this.#chunk(this.#pending, true);
  }
}

function unwrap(identity: Identity, share: Buffer, body: Buffer): Buffer | null {
  try {
    const wrap = wrapKey(diffieHellman({ privateKey: identity.key, publicKey: publicKey(share) }), share, rawPublic(identity.key));
    const open = createDecipheriv("chacha20-poly1305", wrap, Buffer.alloc(12), { authTagLength: TAG });
    open.setAuthTag(body.subarray(-TAG));
    return Buffer.concat([open.update(body.subarray(0, -TAG)), open.final()]);
  } catch {
    return null;
  }
}

export function seal(clear: Uint8Array, recipients: readonly Recipient[]): Buffer {
  const sealer = new Sealer(recipients);
  return Buffer.concat([sealer.update(clear), sealer.final()]);
}
export function open(sealed: Uint8Array, identities: readonly Identity[]): Buffer {
  const opener = new Opener(identities);
  return Buffer.concat([opener.update(sealed), opener.final()]);
}
export const sha256 = (data: Uint8Array | string): string => createHash("sha256").update(data).digest("hex");
