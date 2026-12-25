import { scheduledTechnicalWatch } from "../../lib/admin/technical-watch-runtime";

type WatchContext = { deploy: { context: string; published: boolean } };

// Every ten minutes, away from the passes of the two other scheduled functions.
export const config = { schedule: "3,13,23,33,43,53 * * * *" };

/** 12-C.4-B — inert unless HERITAGE_TECHNICAL_WATCH is "enabled". */
export default async function handler(_request: Request, context: WatchContext): Promise<Response> {
  if (context.deploy?.context !== "production" || !context.deploy.published) return new Response(null, { status: 204 });
  try {
    const result = await scheduledTechnicalWatch();
    if (result !== "disabled") console.info(`technical-watch result=${result}`);
    return new Response(null, { status: result === "mail_failed" ? 500 : result === "recovery_locked" ? 503 : 204 });
  } catch {
    console.error("technical-watch failed");
    return new Response(null, { status: 500 });
  }
}
