import { scheduledFamilyMail, type FamilyMailPass } from "../../lib/mail/family-mail-runtime";

type MailContext = { deploy: { context: string; published: boolean } };

// Every ten minutes, away from the passes of the other scheduled functions: a
// mail whose outcome is unknown is only safe to repeat for a few minutes.
export const config = { schedule: "7,17,27,37,47,57 * * * *" };

const line = (name: string, count: FamilyMailPass["digests"]) =>
  `${name}=${count === "deferred" ? count : `${count.sent}/${count.refused}/${count.unknown}`}`;

/**
 * 09-Q — the mails to families, apart from the payments and the deletions.
 * Inert unless HERITAGE_FAMILY_MAIL is "enabled". Counts only in the logs.
 */
export default async function handler(_request: Request, context: MailContext): Promise<Response> {
  if (context.deploy?.context !== "production" || !context.deploy.published) return new Response(null, { status: 204 });
  try {
    const result = await scheduledFamilyMail();
    if (typeof result === "string") {
      if (result !== "disabled") console.info(`family-mail result=${result}`);
      return new Response(null, { status: result === "disabled" ? 204 : result === "recovery_locked" ? 503 : 500 });
    }
    console.info(`family-mail sent/refused/unknown ${line("confirmations", result.confirmations)} ${line("digests", result.digests)}`);
    return new Response(null, { status: result.failed ? 500 : 204 });
  } catch {
    console.error("family-mail failed");
    return new Response(null, { status: 500 });
  }
}
