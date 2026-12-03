import { createServiceRoleSupabaseClient } from "../supabase/service-role-client";
import { deletionKey, deletionUuid, registerNextDeletion, type DeletionReceipt } from "./deletion-ledger";
import { netlifyDeletionRegister } from "./netlify-deletion-register";

export async function resumeNextMemorialDeletion(): Promise<string | null> {
  const epoch = process.env.HERITAGE_DELETION_REGISTER_EPOCH;
  if (!deletionUuid(epoch)) throw new Error("Deletion register epoch unavailable");
  const repository = createServiceRoleSupabaseClient();
  const deadline = AbortSignal.timeout(10_000);
  return registerNextDeletion({
    async claim(p_epoch) {
      const { data, error } = await repository.rpc("claim_memorial_deletion_receipt_v1", { p_epoch }).abortSignal(deadline);
      if (error) throw new Error("Deletion claim unavailable");
      return data as (DeletionReceipt & { envelope: string | null }) | null;
    },
    async seal(p_id, p_envelope) {
      const { data, error } = await repository.rpc("seal_memorial_deletion_receipt_v1", { p_id, p_envelope }).abortSignal(deadline);
      if (error || typeof data !== "string") throw new Error("Deletion seal unavailable");
      return data;
    },
    async finish(p_epoch, p_id, p_digest) {
      const { data, error } = await repository.rpc("finish_memorial_deletion_receipt_v1", { p_epoch, p_id, p_digest }).abortSignal(deadline);
      if (error) throw new Error("Deletion finalization unavailable");
      return data === true;
    },
  }, netlifyDeletionRegister(process.env, deadline), epoch, deletionKey(process.env.HERITAGE_DELETION_RECEIPT_KEY));
}
