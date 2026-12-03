import { createServerScheduledMediaSweepDeps } from "../../lib/media/server-scheduled-media-sweep";
import { formatMediaSweepReport, readMediaSweepMode, runScheduledMediaSweep } from "../../lib/media/scheduled-media-sweep";
import { runScheduledMemorialDeletionPurge } from "../../lib/owner/server-memorial-deletion-purge";
import { resumeNextMemorialDeletion } from "../../lib/owner/server-deletion-register";
import { heritageTrafficAllowed } from "../../lib/owner/deletion-recovery-gate";

type SweepContext = { deploy: { context: string; published: boolean } };

export const config = { schedule: "0 * * * *" };

export default async function handler(_request: Request, context: SweepContext): Promise<Response> {
  const mode = readMediaSweepMode();
  const deletionEnabled = process.env.HERITAGE_MEMORIAL_DELETION === "enabled";
  if ((!deletionEnabled && mode === "off") || context.deploy?.context !== "production" || !context.deploy.published) {
    return new Response(null, { status: 204 });
  }
  if (!heritageTrafficAllowed()) return new Response(null, { status: 503 });

  let failed = false;
  // One bounded attempt per existing sweep. Run beside cleanup so its budget
  // does not extend the Storage/Mux worker's admission window.
  const resumption = deletionEnabled ? resumeNextMemorialDeletion().catch(() => {
    failed = true;
    console.error("memorial-deletion-register retry unavailable");
  }) : null;
  if (deletionEnabled) {
    try {
      const result = await runScheduledMemorialDeletionPurge();
      console.info(`memorial-deletion-purge result=${result}`);
    } catch {
      failed = true;
      console.error("memorial-deletion-purge failed");
    }
  }
  if (mode !== "off") {
    try {
      const report = await runScheduledMediaSweep(createServerScheduledMediaSweepDeps(), { mode, limit: 25 });
      console.info(formatMediaSweepReport(report));
    } catch {
      failed = true;
      console.error(`media-sweep mode=${mode} failed`);
    }
  }
  await resumption;
  return new Response(null, { status: failed ? 500 : 204 });
}
