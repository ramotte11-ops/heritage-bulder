import { heritageTrafficAllowed } from "@/lib/owner/deletion-recovery-gate";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { readBrevoCredits, sendBrevoMail, type MailMessage, type SendResult } from "./brevo";
import { readFamilyMail, type FamilyMailConfig } from "./family-mail-settings";
import { composeDigestMail, composePublicationMail, type DigestMemorial } from "./family-mails";

/**
 * SERVER ONLY. 09-Q — reserves, sends and records the mails to families.
 *
 * The database decides who receives what and reserves each mail before it
 * leaves (migrations 20261229090000 and 20261229100000): two passes at once
 * never send the same one. An unknown outcome is not recorded; the database
 * offers it once more, with the same key, or never.
 */
type Rpc = (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string } | null }>;

export interface FamilyMailDeps {
  config: FamilyMailConfig;
  rpc: Rpc;
  send: (message: MailMessage) => Promise<SendResult>;
  /** What the shared Brevo account can still send; `null` when unknown. */
  credits: () => Promise<number | null>;
  now: () => Date;
}

/** Kept for the sign-in codes, which leave from the same account: they always come first. */
export const SIGN_IN_RESERVE = 100;
const BATCH = 10;
/** No new batch after this: a scheduled pass is cut fifteen seconds after its start. */
const LAST_BATCH_MS = 7_000;

interface ConfirmationRow {
  memorial_id: string; mail_key: string; email: string; language: string | null;
  display_name: string | null; slug: string; accessible_until: string | null;
}
interface DigestRow {
  digest_id: string; mail_key: string; email: string; rhythm: "daily" | "weekly"; first_received_at: string; memorials: DigestMemorial[];
}

async function call<T>(rpc: Rpc, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await rpc(name, args);
  if (error) throw new Error(`${name} failed: ${error.code ?? "unknown"}`);
  return data as T;
}

async function deliver(deps: FamilyMailDeps, message: MailMessage, mark: { name: string; args: Record<string, unknown> }): Promise<SendResult> {
  const result = await deps.send(message);
  if (result.status !== "unknown") {
    try {
      const marked = await call<string>(deps.rpc, mark.name, {
        ...mark.args, p_mail_key: message.key,
        p_status: result.status === "sent" ? "sent" : "failed",
        p_provider_message_id: result.status === "sent" ? result.id : null,
      });
      if (marked !== "updated") console.error(`family-mail: ${mark.name} answered ${marked}`);
    } catch (error) {
      // Offered once more with the same key: Brevo recognises it.
      console.error("family-mail: outcome not recorded:", error instanceof Error ? error.message : "unknown");
    }
  }
  return result;
}

export interface MailCount { sent: number; refused: number; unknown: number; stopped: boolean }

function countOf(results: readonly SendResult[]): MailCount {
  const of = (status: SendResult["status"]) => results.filter((result) => result.status === status).length;
  return { sent: of("sent"), refused: of("refused"), unknown: of("unknown"), stopped: results.some((result) => result.status === "refused" && result.stop) };
}

/** One tribute just published, or everything waiting. */
export async function sendConfirmations(deps: FamilyMailDeps, memorialId: string | null, limit: number): Promise<MailCount> {
  const rows = await call<ConfirmationRow[]>(deps.rpc, "claim_publication_confirmations_v1", {
    p_now: deps.now().toISOString(), p_memorial_id: memorialId, p_limit: limit,
  });
  return countOf(await Promise.all(rows.map((row) => deliver(deps, {
    to: row.email, key: row.mail_key,
    ...composePublicationMail({
      memorialId: row.memorial_id, language: row.language, displayName: row.display_name, slug: row.slug, accessibleUntil: row.accessible_until,
    }, deps.config.origin),
  }, { name: "mark_publication_confirmation_v1", args: { p_memorial_id: row.memorial_id } }))));
}

async function sendDigests(deps: FamilyMailDeps, limit: number): Promise<MailCount> {
  const now = deps.now();
  const rows = await call<DigestRow[]>(deps.rpc, "claim_family_digests_v1", { p_now: now.toISOString(), p_limit: limit });
  return countOf(await Promise.all(rows.map((row) => deliver(deps, {
    to: row.email, key: row.mail_key,
    ...composeDigestMail({ rhythm: row.rhythm, firstReceivedAt: row.first_received_at, memorials: row.memorials }, deps.config.origin, now),
  }, { name: "mark_family_digest_v1", args: { p_digest_id: row.digest_id } }))));
}

export interface FamilyMailPass {
  confirmations: MailCount | "deferred";
  digests: MailCount | "deferred";
  failed: boolean;
}

/**
 * One scheduled pass. Confirmations first. Nothing is even reserved for a
 * digest while the account is low, or while nobody can tell: it waits for a
 * later pass, or for the next day.
 */
export async function runFamilyMailPass(deps: FamilyMailDeps): Promise<FamilyMailPass> {
  const startedAt = deps.now().getTime();
  const credits = await deps.credits();
  let room = credits === null ? null : Math.max(0, credits - SIGN_IN_RESERVE);
  let failed = false;

  let confirmations: FamilyMailPass["confirmations"] = "deferred";
  if (room !== 0) {
    try {
      confirmations = await sendConfirmations(deps, null, Math.min(BATCH, room ?? BATCH));
      if (room !== null) room = Math.max(0, room - confirmations.sent - confirmations.unknown);
      if (confirmations.stopped) room = 0;
    } catch (error) {
      failed = true;
      console.error("family-mail confirmations:", error instanceof Error ? error.message : "unknown");
    }
  }

  let digests: FamilyMailPass["digests"] = "deferred";
  try {
    while (room !== null && room > 0 && deps.now().getTime() - startedAt < LAST_BATCH_MS) {
      const size: number = Math.min(BATCH, room);
      const batch = await sendDigests(deps, size);
      const before: MailCount = digests === "deferred" ? { sent: 0, refused: 0, unknown: 0, stopped: false } : digests;
      digests = {
        sent: before.sent + batch.sent, refused: before.refused + batch.refused, unknown: before.unknown + batch.unknown, stopped: batch.stopped,
      };
      room -= batch.sent + batch.unknown;
      if (batch.stopped || batch.sent + batch.refused + batch.unknown < size) break;
    }
  } catch (error) {
    failed = true;
    console.error("family-mail digests:", error instanceof Error ? error.message : "unknown");
  }
  return { confirmations, digests, failed };
}

function liveDeps(config: FamilyMailConfig): FamilyMailDeps {
  const client = createServiceRoleSupabaseClient();
  return {
    config,
    rpc: (name, args) => client.rpc(name, args),
    send: (message) => sendBrevoMail(config, message),
    credits: () => readBrevoCredits(config),
    now: () => new Date(),
  };
}

export type ScheduledFamilyMail = FamilyMailPass | "disabled" | "incomplete" | "recovery_locked";

export async function scheduledFamilyMail(env: NodeJS.ProcessEnv = process.env): Promise<ScheduledFamilyMail> {
  const setting = readFamilyMail(env);
  if (setting.status === "off") return "disabled";
  // The database is being restored: nobody hears from it.
  if (!heritageTrafficAllowed(env)) return "recovery_locked";
  if (setting.status === "incomplete") return "incomplete";
  return runFamilyMailPass(liveDeps(setting.config));
}

/**
 * Right after a first publication, once the family has its answer: whatever
 * happens here, the tribute is published. What did not leave is taken up by
 * the next scheduled pass.
 */
export async function confirmPublicationByMail(memorialId: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  try {
    const setting = readFamilyMail(env);
    if (setting.status !== "ready" || !heritageTrafficAllowed(env)) return;
    const deps = liveDeps(setting.config);
    const credits = await deps.credits();
    if (credits !== null && credits <= SIGN_IN_RESERVE) return;
    await sendConfirmations(deps, memorialId, 1);
  } catch (error) {
    console.error("family-mail after publication:", error instanceof Error ? error.message : "unknown");
  }
}
