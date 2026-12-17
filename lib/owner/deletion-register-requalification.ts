import { createHash } from "node:crypto";

/**
 * Chef 15 — requalification of the deletion register for native Netlify
 * access, without any human handling the receipt key.
 *
 * The deployed runtime already holds the epoch, site and key: it computes the
 * native digest itself and proves, through the existing status function, that
 * the same values reproduce the historically qualified digest. This module only
 * turns those observed facts into the SQL Editor block the operator pastes into
 * Supabase B. The block calls the official `qualify_memorial_deletion_register_v1`
 * under atomic guards and changes nothing if any guard fails.
 */

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const hex64 = /^[0-9a-f]{64}$/;

/**
 * The digest qualified before native access: it also bound the personal
 * Netlify token. Computable only while that variable still exists (until the
 * token variable is removed); it is hashed here, never used for access.
 */
export function historicalRegisterDigest(epoch: string, site: string, keyHex: string, token: string): string {
  return createHash("sha256")
    .update(JSON.stringify(["heritage-deletion-register-v1", "eu-central-1", epoch, site, keyHex, token]))
    .digest("hex");
}

export interface RequalificationFacts {
  /** Register epoch, as stored in Supabase B. */
  epoch: string;
  /** Digest currently qualified in Supabase B, reproduced by the runtime. */
  historical: string;
  /** Digest of the native configuration, computed by the runtime. */
  native: string;
  /** Confirmed rank read in Supabase B and checked in the register. */
  rank: number;
  /** Digest of the confirmed head, as stored in Supabase B. */
  head: string;
}

/**
 * The SQL Editor block. Every value is validated before it is embedded: only
 * a UUID, hexadecimal digests and an integer can reach the SQL text.
 */
export function requalificationBlock({ epoch, historical, native, rank, head }: RequalificationFacts): string {
  if (!uuid.test(epoch) || !hex64.test(historical) || !hex64.test(native) || !hex64.test(head)
    || historical === native || !Number.isSafeInteger(rank) || rank < 0 || rank === Number.MAX_SAFE_INTEGER) {
    throw new Error("Invalid requalification facts");
  }
  return `do $$
declare
  r public.memorial_deletion_register%rowtype;
begin
  select * into strict r from public.memorial_deletion_register where singleton for update;
  if r.epoch is distinct from '${epoch}'::uuid then
    raise exception 'STOP — époque différente. Rien n''a été modifié.';
  end if;
  if r.configuration_digest = '${native}' then
    raise notice 'Déjà qualifié en accès natif : aucune écriture.';
    return;
  end if;
  if r.configuration_digest is distinct from '${historical}' then
    raise exception 'STOP — la configuration historique ne correspond pas. Rien n''a été modifié.';
  end if;
  if r.frozen then
    raise exception 'STOP — registre gelé. Rien n''a été modifié.';
  end if;
  if r.last_rank <> ${rank} or r.last_digest <> '${head}' then
    raise exception 'STOP — le registre a changé depuis la lecture. Rien n''a été modifié.';
  end if;
  if exists (select from public.memorial_deletion_operations where finalized_at is null) then
    raise exception 'STOP — une fermeture est en attente. Rien n''a été modifié.';
  end if;
  if not public.qualify_memorial_deletion_register_v1(r.epoch, '${native}') then
    raise exception 'STOP — qualification refusée. Rien n''a été modifié.';
  end if;
end;
$$;

select case when epoch = '${epoch}'::uuid and configuration_digest = '${native}' and last_rank = ${rank} and not frozen
  then 'OK — B3 : registre requalifié en accès natif (rang ${rank})'
  else 'ECHEC — B3 : état inattendu, prévenir le Chef 15' end as resultat
from public.memorial_deletion_register where singleton;
`;
}
