import { heritageTrafficAllowed } from "@/lib/owner/deletion-recovery-gate";
import { runtimeDeletionRegisterAccess } from "@/lib/owner/netlify-deletion-register";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { observeMaintenanceStatus } from "./maintenance-status";
import type { Finding, ServiceId } from "./services-health";
import { observeServices } from "./services-observation";
import { isOfficialSupabase } from "./services-probes";
import { composeAlertMail, readAlertMail, sendAlertMail, type AlertMailSetting } from "./technical-alert-mail";
import { advanceWatch, initialWatchState, type WatchState } from "./technical-watch";
import { blobsWatchStore, databaseWatchStore, type WatchStore } from "./technical-watch-stores";

/** SERVER ONLY. Mission 12-C.4-B — one pass of the watch, called by its scheduled function. */
export interface WatchDeps {
  stores: WatchStore[];
  observe: () => Promise<Record<ServiceId, Finding>>;
  mail: AlertMailSetting;
  send: typeof sendAlertMail;
  now: () => Date;
  newId: () => string;
}

export type WatchResult = "done" | "superseded" | "mail_failed";

/**
 * Fails when no store can remember this pass: an alert that could not be remembered would be repeated.
 * A pass is cut fifteen seconds after its start: during an outage, waiting for the
 * silent service in the memory AND in the checks would leave no time for the alert.
 */
export async function runTechnicalWatch({ stores, observe, mail, send, now, newId }: WatchDeps): Promise<WatchResult> {
  const [reads, findings] = await Promise.all([Promise.all(stores.map(async (store) => {
    try {
      return [{ store, ...(await store.load()) }];
    } catch {
      console.error("technical-watch store unreadable:", store.name);
      return [];
    }
  })), observe()]);
  const loaded = reads.flat();
  if (loaded.length === 0) throw new Error("No watch store available");

  const tags = new Map(loaded.map(({ store, tag }) => [store, tag]));
  /** Did not answer during this pass: the next pass asks it again. */
  const silent = new Set<WatchStore>();
  /** In a fixed order: the first store decides between two simultaneous passes. */
  async function save(state: WatchState): Promise<"saved" | "superseded"> {
    let saved = 0;
    for (const { store } of loaded) {
      if (silent.has(store)) continue;
      try {
        const { saved: written, tag } = await store.save(state, tags.get(store));
        if (!written) return "superseded";
        tags.set(store, tag);
        saved += 1;
      } catch {
        console.error("technical-watch store not written:", store.name);
        silent.add(store);
      }
    }
    if (saved === 0) throw new Error("Watch state not kept");
    return "saved";
  }

  const previous = loaded.map(({ state }) => state).filter((state) => state !== null)
    .reduce<WatchState | null>((a, b) => (a && a.revision >= b.revision ? a : b), null);
  const at = now().toISOString();
  const state = advanceWatch(previous ?? initialWatchState(at), findings, at, { mail: mail.status, newId });
  if ((await save(state)) === "superseded") return "superseded";

  if (mail.status !== "ready" || state.outbox.length === 0) return mail.status === "incomplete" ? "mail_failed" : "done";
  const message = composeAlertMail(state, mail.config.origin);
  let delivered = true;
  try {
    if (message) await send(mail.config, message);
  } catch {
    // Kept in the outbox: tried again at the next pass.
    delivered = false;
    console.error("technical-watch e-mail not sent");
  }
  const outcome: WatchState = { ...state, revision: state.revision + 1, ...(delivered ? { outbox: [], mail: "ready" } : { mail: "failing" }) };
  if (delivered || state.mail !== "failing") await save(outcome);
  return delivered ? "done" : "mail_failed";
}

export type ScheduledWatchResult = WatchResult | "disabled" | "recovery_locked";

export async function scheduledTechnicalWatch(env: NodeJS.ProcessEnv = process.env): Promise<ScheduledWatchResult> {
  if (env.HERITAGE_TECHNICAL_WATCH !== "enabled") return "disabled";
  // The site is closed on purpose: nothing here would be an incident.
  if (!heritageTrafficAllowed(env)) return "recovery_locked";
  const blobs = blobsWatchStore(runtimeDeletionRegisterAccess(env));
  return runTechnicalWatch({
    stores: [...(blobs ? [blobs] : []), ...(isOfficialSupabase(env) ? [databaseWatchStore(createServiceRoleSupabaseClient())] : [])],
    observe: () => observeServices(observeMaintenanceStatus),
    mail: readAlertMail(env), send: sendAlertMail, now: () => new Date(), newId: () => crypto.randomUUID(),
  });
}
