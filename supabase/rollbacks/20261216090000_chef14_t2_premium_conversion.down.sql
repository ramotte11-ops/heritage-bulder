-- 14-T2 — retour arrière de 20261216090000_chef14_t2_premium_conversion.sql.
--
-- Rétablit à l'identique :
--   * upgrade_memorial_access_v1 (corps M1-A, 20261024180000) ;
--   * lock_entitlement_memorial_for_deletion_v1 (corps 11-C, 20261202100000) ;
--   * la contrainte heritage_hh1.rights.state (T1 : available | revoked) ;
--   * le commentaire 11-B de memorials.voluntarily_withdrawn_at.
-- Supprime le déclencheur de continuité, le moteur commun, les fonctions de
-- conversion par clé et le journal heritage_hh1.consumptions.
--
-- Refusé (SQLSTATE 55000) dès qu'une clé a été consommée par conversion
-- (journal non vide, droit HH1 « redeemed », événement « activation_key ») :
-- supprimer ces traces effacerait la preuve d'attribution d'un droit payé ou
-- offert. Aucune donnée n'est jamais modifiée ici. Les retraits posés par la
-- règle F1 restent des choix de publication ordinaires (11-B) : la famille
-- les lève comme tout retrait.
begin;

lock table heritage_hh1.consumptions, heritage_hh1.rights, public.memorial_access_events in share mode;

do $$
begin
  if exists (select 1 from heritage_hh1.consumptions)
     or exists (select 1 from heritage_hh1.rights where state = 'redeemed')
     or exists (select 1 from public.memorial_access_events where source = 'activation_key') then
    raise exception '14-T2 rollback refused: a key has already been consumed by a Premium conversion'
      using errcode = '55000';
  end if;
end;
$$;

drop function public.convert_memorial_with_activation_key_v1(uuid, uuid, uuid, text, uuid);
drop function public.preview_memorial_key_conversion_v1(uuid, uuid, uuid, text);
drop function public.premium_key_conversion_check_v1(uuid, uuid, text, timestamptz);
drop function public.premium_conversion_state_v1(uuid);

drop trigger memorials_t2_conversion_continuity on public.memorials;
drop function public.memorials_conversion_continuity_v1();

create or replace function public.upgrade_memorial_access_v1(
  p_memorial_id uuid,
  p_owner_id uuid,
  p_source text,
  p_external_reference text
)
returns table (outcome text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_memorial public.memorials%rowtype;
  v_existing uuid;
  v_now timestamptz := clock_timestamp();
begin
  if p_memorial_id is null or p_owner_id is null
     or p_source is null or p_source not in ('direct_payment', 'admin')
     or nullif(btrim(p_external_reference), '') is null then
    raise exception 'invalid memorial upgrade request' using errcode = '22023';
  end if;

  select * into v_memorial from public.memorials m where m.id = p_memorial_id for update;
  if not found or v_memorial.owner_id is distinct from p_owner_id or v_memorial.status = 'archived' then
    return query select 'refused'::text;
    return;
  end if;

  select ev.memorial_id into v_existing
    from public.memorial_access_events ev
   where ev.source = p_source and ev.external_reference = p_external_reference;
  if found then
    if v_existing = p_memorial_id then
      return query select 'already_complete'::text;
    else
      return query select 'refused'::text;
    end if;
    return;
  end if;

  if v_memorial.access_level = 'complet' then
    return query select 'already_complete'::text;
    return;
  end if;

  update public.memorials
     set access_level = 'complet',
         access_level_changed_at = v_now
   where id = p_memorial_id;

  begin
    insert into public.memorial_access_events
      (memorial_id, owner_id, event, from_level, to_level, source, external_reference, created_at)
    values
      (p_memorial_id, p_owner_id, 'access.upgraded', 'avis', 'complet', p_source, p_external_reference, v_now);
  exception when unique_violation then
    -- La même référence vient d'être consommée par une autre transaction :
    -- rien n'est conservé de ce passage-ci.
    raise exception 'external reference already used' using errcode = 'HD409';
  end;

  return query select 'upgraded'::text;
end;
$$;
revoke all on function public.upgrade_memorial_access_v1(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.upgrade_memorial_access_v1(uuid, uuid, text, text) to service_role;

drop function public.premium_conversion_core_v1(uuid, uuid, text, text);
drop function public.memorial_conversion_recoverable_v1(public.memorials, timestamptz);

create or replace function public.lock_entitlement_memorial_for_deletion_v1(p_entitlement_id uuid)
returns table (memorial_id uuid, permanently_deleted_at timestamptz)
language sql security definer set search_path = ''
as $$
  select m.id,m.permanently_deleted_at from public.memorials m
  where m.entitlement_id=p_entitlement_id for share;
$$;
revoke all on function public.lock_entitlement_memorial_for_deletion_v1(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.lock_entitlement_memorial_for_deletion_v1(uuid) to service_role;

drop table heritage_hh1.consumptions;
drop function heritage_hh1.immutable_consumption();

alter table heritage_hh1.rights drop constraint rights_state_check;
alter table heritage_hh1.rights
  add constraint rights_state_check check (state in ('available', 'revoked'));

comment on column public.memorials.voluntarily_withdrawn_at is
  'Owner publication choice. Commercial conversion and expiry leave it intact.';

notify pgrst, 'reload schema';

commit;
