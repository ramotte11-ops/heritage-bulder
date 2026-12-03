import {
  ALBUM_VARIANT_FILE_NAME,
  ALBUM_VARIANT_MAX_BYTES,
  ALBUM_VARIANT_MAX_SIDE,
  MEDIA_PENDING_TTL_MS,
  SIGNED_UPLOAD_PERMISSION_TTL_MS,
} from "@/config/media";
import { readImageDimensions } from "./image-dimensions";
import { detectImageMimeType } from "./image-signature";
import { buildMediaObjectPrefix } from "./media-path";

/**
 * 10-B3-B — la variante d'album d'une photographie de galerie.
 *
 * Un fichier VOISIN de l'original, dans le même préfixe
 * `<hommage>/<média>/album-960.webp`, SANS ligne `media` : elle ne prend
 * aucune place commerciale, part avec son média au nettoyage par préfixe
 * (11-D) et à la purge (11-C), et n'est servie que si le serveur l'a
 * validée et enregistrée (`media.album_variant_bytes`). Sinon : repli sur
 * l'image principale, jamais d'image cassée.
 *
 * Ce module est pur (aucune E/S) : chemins, contrôle de la durée réelle
 * d'une permission d'envoi, validation des octets réels. Le décodage est
 * injecté (sharp côté serveur, un faux en test).
 */

export function buildAlbumVariantPath(input: { memorialId: string; mediaId: string }): string {
  return `${buildMediaObjectPrefix(input)}/${ALBUM_VARIANT_FILE_NAME}`;
}

/** Marge sous la fenêtre de sécurité du nettoyage (3 h) qu'une permission doit respecter. */
export const VARIANT_PERMISSION_SAFETY_MARGIN_MS = 30 * 60 * 1000;

/**
 * Durée RÉELLE d'une permission d'envoi signée : l'échéance lue dans le
 * jeton lui-même (charge utile JWT `exp`), jamais supposée. La permission
 * n'est remise au navigateur que si elle expire avant la fenêtre de
 * sécurité du nettoyage (réservation + 3 h, moins une marge) et pas plus
 * tard que la durée documentée de la plateforme (2 h) après son émission.
 * Un jeton illisible n'est jamais remis (repli sans variante).
 */
export function uploadPermissionIsBounded(input: {
  token: string;
  issuedAtMs: number;
  reservationCreatedAtMs: number;
}): boolean {
  const exp = readTokenExpiry(input.token);
  if (exp === null) return false;
  const expMs = exp * 1000;
  if (expMs <= input.issuedAtMs) return false;
  if (expMs > input.issuedAtMs + SIGNED_UPLOAD_PERMISSION_TTL_MS + 60_000) return false;
  return expMs <= input.reservationCreatedAtMs + MEDIA_PENDING_TTL_MS - VARIANT_PERMISSION_SAFETY_MARGIN_MS;
}

function readTokenExpiry(token: string): number | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as { exp?: unknown };
    return typeof payload.exp === "number" && Number.isSafeInteger(payload.exp) ? payload.exp : null;
  } catch {
    return null;
  }
}

/** Ce que le décodeur serveur rapporte d'une image réellement décodée. */
export interface DecodedVariant {
  format: string;
  width: number;
  height: number;
  /**
   * EXIF, XMP ou IPTC présents (position, appareil, auteur…) : la variante
   * est refusée — aucune métadonnée personnelle n'est servie.
   */
  hasMetadata: boolean;
  /**
   * Taille du profil couleur ICC (0 si absent). Le navigateur en intègre un
   * (sRGB, environ 0,5 Ko) dans chaque WebP de canvas, originaux compris :
   * c'est de la colorimétrie, nécessaire au rendu fidèle, pas une donnée
   * personnelle. Il est borné pour ne rien pouvoir dissimuler.
   */
  iccBytes?: number;
}

/** Profil couleur admis dans une variante (sRGB de navigateur ≈ 456 octets). */
export const ALBUM_VARIANT_MAX_ICC_BYTES = 4096;

export type VariantDecoder = (bytes: Uint8Array) => Promise<DecodedVariant>;

export type AlbumVariantVerdict =
  | { ok: true; bytes: number; width: number; height: number }
  | { ok: false; reason: "too_large" | "not_webp" | "undecodable" | "dimensions" | "orientation" | "metadata" };

/**
 * Valide les octets réels d'une variante contre l'original prêt : WebP par
 * signature ET au décodage, décodable entièrement, grand côté ≤ 960 et ≤
 * celui de l'original, même orientation et même proportion (±1,5 %),
 * poids ≤ 300 Ko, aucune métadonnée.
 */
export async function validateAlbumVariant(
  bytes: Uint8Array,
  original: { width: number; height: number },
  decode: VariantDecoder,
): Promise<AlbumVariantVerdict> {
  if (bytes.byteLength === 0 || bytes.byteLength > ALBUM_VARIANT_MAX_BYTES) return { ok: false, reason: "too_large" };
  if (detectImageMimeType(bytes.subarray(0, 16)) !== "image/webp") return { ok: false, reason: "not_webp" };
  const header = readImageDimensions(bytes, "image/webp");
  if (header === null) return { ok: false, reason: "undecodable" };
  let decoded: DecodedVariant;
  try {
    decoded = await decode(bytes);
  } catch {
    return { ok: false, reason: "undecodable" };
  }
  if (decoded.format !== "webp") return { ok: false, reason: "not_webp" };
  if (decoded.width !== header.width || decoded.height !== header.height) return { ok: false, reason: "undecodable" };
  const longest = Math.max(decoded.width, decoded.height);
  if (decoded.width < 1 || decoded.height < 1 || longest > ALBUM_VARIANT_MAX_SIDE || longest > Math.max(original.width, original.height)) {
    return { ok: false, reason: "dimensions" };
  }
  const originalLandscape = original.width >= original.height;
  if ((decoded.width >= decoded.height) !== originalLandscape && original.width !== original.height) {
    return { ok: false, reason: "orientation" };
  }
  const ratio = decoded.width / decoded.height;
  const originalRatio = original.width / original.height;
  if (Math.abs(ratio - originalRatio) / originalRatio > 0.015) return { ok: false, reason: "orientation" };
  if (decoded.hasMetadata || (decoded.iccBytes ?? 0) > ALBUM_VARIANT_MAX_ICC_BYTES) return { ok: false, reason: "metadata" };
  return { ok: true, bytes: bytes.byteLength, width: decoded.width, height: decoded.height };
}

/** Dimensions de la variante d'un original (jamais agrandie). */
export function albumVariantSize(width: number, height: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= ALBUM_VARIANT_MAX_SIDE) return { width, height };
  const k = ALBUM_VARIANT_MAX_SIDE / longest;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}
