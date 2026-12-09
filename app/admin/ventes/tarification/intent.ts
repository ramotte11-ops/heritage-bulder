import "server-only";

import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import type { VerifiedAdmin } from "@/lib/admin/commerce-access";
import type { AdminPriceChangeView } from "@/lib/admin/price-access";
import { getSupabaseServiceRoleEnv } from "@/lib/supabase/env";

export type Operation =
  | { kind: "prepare"; requestId: string; amountMinor?: number }
  | { kind: "adopt"; requestId: string }
  | { kind: "reuse"; requestId: string; versionId: string; amountMinor: number }
  | { kind: "verify" | "resume" | "cancel" | "abandon"; versionId: string }
  | { kind: "confirm"; versionId: string; confirmation: string }
  | { kind: "inspect" };

export type Intent =
  | { type: "operation"; operation: Operation }
  | { type: "mfa"; interrupted: boolean; next: { operation: Operation } | { versionId: string } | null };

const TOKEN_AGE_MS = 30 * 60 * 1000;

function key() {
  const { serviceRoleKey } = getSupabaseServiceRoleEnv();
  return createHmac("sha256", serviceRoleKey).update("heritage/admin/tarification/intent/v1").digest();
}

function scope(admin: VerifiedAdmin) {
  return Buffer.from(JSON.stringify([admin.userId, admin.sessionId]));
}

export function sealIntent(admin: VerifiedAdmin, intent: Intent): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv).setAAD(scope(admin));
  const body = Buffer.concat([cipher.update(JSON.stringify({ intent, issuedAt: Date.now() })), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

export function openIntent(admin: VerifiedAdmin, token: unknown): Intent | null {
  if (typeof token !== "string" || token.length > 1024 || !/^[\w-]+$/.test(token)) return null;
  try {
    const bytes = Buffer.from(token, "base64url");
    if (bytes.length <= 28 || bytes.toString("base64url") !== token) return null;
    const decipher = createDecipheriv("aes-256-gcm", key(), bytes.subarray(0, 12))
      .setAAD(scope(admin)).setAuthTag(bytes.subarray(12, 28));
    const { intent, issuedAt } = JSON.parse(Buffer.concat([
      decipher.update(bytes.subarray(28)), decipher.final(),
    ]).toString()) as { intent: Intent; issuedAt: number };
    const age = Date.now() - issuedAt;
    return age >= 0 && age <= TOKEN_AGE_MS ? intent : null;
  } catch {
    return null;
  }
}

export function parseTariffAmount(input: unknown): number | null {
  if (typeof input !== "string") return null;
  const match = /^(\d{1,5})(?:[,.](\d{1,2}))?$/.exec(input.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return cents >= 100 && cents <= 1_000_000 ? cents : null;
}

type ChangeOperation = Exclude<Operation, { kind: "prepare" | "adopt" | "inspect" }>;

export function allowedChangeOperations({ change, nextStep }: AdminPriceChangeView): ChangeOperation["kind"][] {
  switch (nextStep) {
    case "create_at_provider":
    case "verify_at_provider":
    case "confirm_provider_result":
    case "reconcile_provider":
    case "verify_again":
      return ["verify", "abandon"];
    case "confirm_activation":
      return /^[0-9a-f]{64}$/.test(change.confirmation ?? "") ? ["confirm", "abandon"] : ["abandon"];
    case "resume_activation":
      return ["resume", "cancel"];
    case "none":
      return change.state === "retired" ? ["reuse"] : [];
    default:
      return [];
  }
}
