-- Chef 09, 09-Q (2/2) — retour arrière de 20261229100000_chef09_family_digest.sql.
--
-- NE FAIT PAS PARTIE DES MIGRATIONS : uniquement sur décision explicite.
-- Fermer d'abord l'interrupteur HERITAGE_FAMILY_MAIL. À exécuter AVANT le
-- retour arrière de 20261229090000. Le journal des envois est conservé ; un
-- rythme hebdomadaire ou « aucun » redevient « désactivé » : rien ne part.
begin;
drop function public.claim_family_digests_v1(timestamptz, integer);
drop function public.mark_family_digest_v1(uuid, uuid, text, text);
-- Définition exacte de 20261119090000.
create or replace function public.set_contributions_digest_preference_v1(p_owner_id uuid, p_enabled boolean)
returns table (contributions_digest boolean)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_owner_id is null or p_enabled is null then
    raise exception 'invalid notification preference' using errcode = '22023';
  end if;
  if not exists (select 1 from public.owners o where o.id = p_owner_id) then
    raise exception 'notification preference refused' using errcode = '42501';
  end if;
  return query
    insert into public.owner_notification_preferences as p (owner_id, contributions_digest, updated_at)
    values (p_owner_id, p_enabled, now())
    on conflict (owner_id) do update
      set contributions_digest = excluded.contributions_digest, updated_at = excluded.updated_at
    returning p.contributions_digest;
end;
$$;
-- La garde C3 ferme toute fonction recréée.
grant execute on function public.set_contributions_digest_preference_v1(uuid, boolean) to service_role;
drop function public.set_family_digest_rhythm_v1(uuid, text);
drop function public.read_family_digest_rhythm_v1(uuid);
alter table public.contributions_digest_log drop column mail_key;
alter table public.owner_notification_preferences drop column digest_resumed_at, drop column digest_rhythm;
commit;
