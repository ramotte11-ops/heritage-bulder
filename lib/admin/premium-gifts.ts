/**
 * Mission 12-C.5 — Premium gifts, as pure functions over what the database
 * names (supabase/migrations/20261225110000_chef12_premium_gifts.sql): a
 * date, a state, a memorial id. Never a key, a hash or a family.
 */
export const GIFT_STATUSES = ["available", "redeemed", "held", "expired", "revoked"] as const;
export type GiftStatus = (typeof GIFT_STATUSES)[number];

export interface PremiumGift {
  id: string;
  status: GiftStatus;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  memorial: { id: string; deleted: boolean } | null;
}

export interface PremiumGiftPage {
  /** False while the database or the independent journal cannot prove a gift: nothing is then created. */
  open: boolean;
  /** Validity of a new gift, read from the HH1 policy. */
  months: number;
  created: number;
  used: number;
  available: number;
  expired: number;
  revoked: number;
  items: PremiumGift[];
  page: number;
  pageCount: number;
}

export const PAGE_SIZE = 20;

/** What a gift gives: the V1 offer, whose family chooses Intemporel or Épure. */
export const GIFT_OFFER = "intemporel";

export function parsePageNumber(value: string | string[] | undefined): number {
  return typeof value === "string" && /^[1-9]\d{0,5}$/.test(value) ? Number(value) : 1;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const isDate = (value: unknown): value is string => typeof value === "string" && !Number.isNaN(Date.parse(value));

function parseGift(value: unknown): PremiumGift | null {
  if (!isRecord(value)) return null;
  const { id, createdAt, expiresAt, usedAt, memorial } = value;
  const status = GIFT_STATUSES.find((known) => known === value.status);
  if (typeof id !== "string" || !status || !isDate(createdAt) || !isDate(expiresAt) || (usedAt !== null && !isDate(usedAt))) return null;
  if (memorial === null) return { id, status, createdAt, expiresAt, usedAt, memorial };
  if (!isRecord(memorial) || typeof memorial.id !== "string" || typeof memorial.deleted !== "boolean") return null;
  return { id, status, createdAt, expiresAt, usedAt, memorial: { id: memorial.id, deleted: memorial.deleted } };
}

/** An answer that is not exactly the contract is a failed read, never a zero. */
export function parseGiftPage(value: unknown, page: number): PremiumGiftPage {
  const failure = new Error("unexpected premium gift page");
  if (!isRecord(value) || !Array.isArray(value.items) || typeof value.open !== "boolean") throw failure;
  const { months, created, used, available, expired, revoked } = value;
  if (![months, created, used, available, expired, revoked].every(isCount)) throw failure;
  const items = value.items.map(parseGift);
  if (!items.every((item) => item !== null)) throw failure;
  return {
    open: value.open, items, page, pageCount: Math.max(1, Math.ceil((created as number) / PAGE_SIZE)),
    ...({ months, created, used, available, expired, revoked } as Pick<PremiumGiftPage, "months" | "created" | "used" | "available" | "expired" | "revoked">),
  };
}

/**
 * Why nothing was handed over.
 * - `code_required`, `code_refused`: a recent second factor is needed;
 * - `unavailable`: no independent journal here, so nothing was attempted;
 * - `already_created`: this very request already created a gift, whose first
 *   key was never seen: it can be replaced;
 * - `not_available`: the gift was used, revoked or has expired;
 * - `unconfirmed`: no answer. Trying again is safe.
 */
export type GiftRefusal =
  | "code_required" | "code_refused" | "too_many_codes" | "denied" | "locked" | "unavailable"
  | "already_created" | "not_available" | "failed" | "unconfirmed";

export type CreateGiftOutcome = { status: "created"; rawKey: string; expiresAt: string } | { status: GiftRefusal };
export type ChangeGiftOutcome = { status: "replaced"; rawKey: string } | { status: "revoked" } | { status: GiftRefusal };
