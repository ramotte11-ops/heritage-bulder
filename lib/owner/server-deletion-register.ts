import { createServiceRoleSupabaseClient } from "../supabase/service-role-client";
import { DeletionReceiptConflict, registerNextDeletion, type DeletionReceipt } from "./deletion-ledger";
import { deletionRegisterConfiguration } from "./deletion-register-configuration";
import { netlifyDeletionRegister, runtimeDeletionRegisterAccess } from "./netlify-deletion-register";

export async function resumeNextMemorialDeletion(): Promise<string | null> {
  const configuration = deletionRegisterConfiguration();
  if (!configuration) throw new Error("Deletion register configuration unavailable");
  // Only the published production deploy appends receipts. Elsewhere the
  // request stays durable, untouched, for the published deploy's next attempt.
  const access = runtimeDeletionRegisterAccess();
  if (!access?.writable) throw new Error("Deletion register unavailable for this deploy");
  const { epoch, digest, key } = configuration;
  const repository = createServiceRoleSupabaseClient();
  const deadline = AbortSignal.timeout(10_000);
  let claimed: string | null = null;
  try { return await registerNextDeletion({
    async claim(p_epoch) {
      const { data, error } = await repository.rpc("claim_memorial_deletion_receipt_v2",
        { p_epoch, p_configuration: digest }).abortSignal(deadline);
      if (error) throw new Error("Deletion claim unavailable");
      const operation = data as (DeletionReceipt & { envelope: string | null }) | null;
      claimed = operation?.id ?? null;
      return operation;
    },
    async seal(p_id, p_envelope) {
      const { data, error } = await repository.rpc("seal_memorial_deletion_receipt_v1", { p_id, p_envelope }).abortSignal(deadline);
      if (error || typeof data !== "string") throw new Error("Deletion seal unavailable");
      return data;
    },
    async finish(p_epoch, p_id, p_digest) {
      const { data, error } = await repository.rpc("finish_memorial_deletion_receipt_v2",
        { p_epoch, p_configuration: digest, p_id, p_digest }).abortSignal(deadline);
      if (error) throw new Error("Deletion finalization unavailable");
      return data === true;
    },
  }, netlifyDeletionRegister(process.env, deadline, access), epoch, key); }
  catch (error) {
    if (claimed) {
      try {
        await repository.rpc("record_memorial_deletion_receipt_failure_v1", {
          p_epoch: epoch, p_configuration: digest, p_id: claimed,
          p_failure: error instanceof DeletionReceiptConflict ? "conflict" : "unavailable",
        }).abortSignal(AbortSignal.timeout(2000));
      } catch {
        // The attempt timestamp is durable even if PostgreSQL cannot record the reason now.
      }
    }
    throw error;
  }
}
