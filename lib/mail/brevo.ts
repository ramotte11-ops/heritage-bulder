import type { FamilyMailConfig } from "./family-mail-settings";

/**
 * SERVER ONLY. 09-Q — the Brevo account HERITAGE already uses, through its API
 * (lib/admin/technical-alert-mail.ts). Never logs an address nor the
 * provider's own message, which could quote it.
 */
export interface MailMessage { to: string; subject: string; html: string; text: string; key: string }

/**
 * - sent: accepted, now or by an earlier attempt with the same key;
 * - refused: explicitly not sent. `stop`: the account itself refuses (credits,
 *   rate, key), the next message would be refused too;
 * - unknown: no answer. The message may have left: only the same key is safe.
 */
export type SendResult = { status: "sent"; id: string | null } | { status: "refused"; stop: boolean } | { status: "unknown" };

const API = "https://api.brevo.com/v3";
const STOPS = new Set([401, 402, 403, 429]);

async function answerOf(response: Response): Promise<Record<string, unknown>> {
  const body: unknown = await response.json().catch(() => null);
  return body !== null && typeof body === "object" ? (body as Record<string, unknown>) : {};
}

export async function sendBrevoMail(
  { apiKey, from }: Pick<FamilyMailConfig, "apiKey" | "from">, { to, subject, html, text, key }: MailMessage, doFetch: typeof fetch = fetch,
): Promise<SendResult> {
  let response: Response;
  try {
    response = await doFetch(`${API}/smtp/email`, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(4_000),
      headers: { "api-key": apiKey, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { name: "HERITAGE", email: from }, to: [{ email: to }], subject, htmlContent: html, textContent: text,
        // Brevo reads its idempotency key here, not among the HTTP headers.
        headers: { idempotencyKey: key },
      }),
    });
  } catch {
    return { status: "unknown" };
  }
  const answer = await answerOf(response);
  if (response.ok) return { status: "sent", id: typeof answer.messageId === "string" ? answer.messageId : null };
  if (answer.code === "duplicate_parameter") return { status: "sent", id: null };
  if (response.status >= 500 || response.status === 408) return { status: "unknown" };
  return { status: "refused", stop: STOPS.has(response.status) || answer.code === "not_enough_credits" };
}

/** What the account can still send, `null` when it cannot be known. */
export async function readBrevoCredits({ apiKey }: Pick<FamilyMailConfig, "apiKey">, doFetch: typeof fetch = fetch): Promise<number | null> {
  try {
    const response = await doFetch(`${API}/account`, {
      redirect: "error", signal: AbortSignal.timeout(3_000), headers: { "api-key": apiKey, accept: "application/json" },
    });
    const { plan } = await answerOf(response);
    if (!response.ok || !Array.isArray(plan)) return null;
    const credits = plan
      .filter((item) => item?.creditsType === "sendLimit" && ["free", "subscription", "payAsYouGo"].includes(item.type))
      .map((item) => item.credits);
    return credits.length > 0 && credits.every((count) => Number.isFinite(count)) ? credits.reduce((sum, count) => sum + count, 0) : null;
  } catch {
    return null;
  }
}
