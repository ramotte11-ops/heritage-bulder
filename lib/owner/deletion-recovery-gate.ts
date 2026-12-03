import { deletionUuid, readDeletionEvidence } from "./deletion-ledger";

export interface HeritageRecoveryRelease {
  incident: string;
  target: string;
  digest: string;
  rank: number;
  verifiedAt: string;
}

export function heritageRecoveryRelease(env: NodeJS.ProcessEnv = process.env): HeritageRecoveryRelease | null {
  const { HERITAGE_RECOVERY_INCIDENT: incident, HERITAGE_RECOVERY_RELEASE: release,
    HERITAGE_RECOVERY_OPERATOR_PUBLIC_KEY: publicKey, NEXT_PUBLIC_SUPABASE_URL: target } = env;
  if (!deletionUuid(incident) || !release || !publicKey || !target) return null;
  try {
    const proof = readDeletionEvidence(publicKey, "release", release) as HeritageRecoveryRelease | null;
    if (!proof || proof.incident !== incident || proof.target !== target
      || typeof proof.digest !== "string" || !/^[0-9a-f]{64}$/.test(proof.digest)
      || !Number.isSafeInteger(proof.rank) || proof.rank < 0
      || typeof proof.verifiedAt !== "string" || !Number.isFinite(Date.parse(proof.verifiedAt))) return null;
    return proof;
  } catch {
    return null;
  }
}

export function heritageTrafficAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NODE_ENV !== "production" && env.CONTEXT !== "production"
    && !env.HERITAGE_RECOVERY_INCIDENT && !env.HERITAGE_RECOVERY_RELEASE
    && !env.HERITAGE_RECOVERY_OPERATOR_PUBLIC_KEY) return true;
  return heritageRecoveryRelease(env) !== null;
}
