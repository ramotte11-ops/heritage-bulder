import { createServerMediaEngineDeps } from "../../lib/media/server-media-engine";
import { formatMediaSweepReport, readMediaSweepMode, runScheduledMediaSweep } from "../../lib/media/scheduled-media-sweep";

type SweepContext = { deploy: { context: string; published: boolean } };

export const config = { schedule: "0 * * * *" };

export default async function handler(_request: Request, context: SweepContext): Promise<Response> {
  const mode = readMediaSweepMode();
  if (mode === "off" || context.deploy?.context !== "production" || !context.deploy.published) {
    return new Response(null, { status: 204 });
  }

  try {
    const report = await runScheduledMediaSweep(createServerMediaEngineDeps(), { mode, limit: 25 });
    console.info(formatMediaSweepReport(report));
    return new Response(null, { status: 204 });
  } catch {
    console.error(`media-sweep mode=${mode} failed`);
    return new Response(null, { status: 500 });
  }
}
