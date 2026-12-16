-- 14-T2 — retour arrière de 20261216090000_chef14_t2_premium_conversion.sql.
--
-- Rétablit à l'identique :
--   * upgrade_memorial_access_v1 (corps M1-A, 20261024180000) ;
--   * lock_entitlement_memorial_for_deletion_v1 (corps 11-C, 20261202100000) ;
--   * memorial_publicly_visible_v1 (corps 11-C, 20261202100000) ;
--   * set_memorial_withdrawal_v1 (corps 13-L1, 20261214090000) ;
--   * heritage_hh1.reserve et heritage_hh1.project (corps T1, 20261214110000) ;
--   * les contraintes heritage_hh1.rights.state (available | revoked) et
--     heritage_hh1.operations.kind (sans « redeem ») de T1.
-- Supprime le déclencheur de continuité, le moteur commun, les fonctions de
-- conversion par clé, l'index de consommation en attente, le journal
-- heritage_hh1.consumptions et la colonne memorials.conversion_kept_private_at.
--
-- Refusé (SQLSTATE 55000), sans rien modifier, dès que :
--   * une clé a été consommée par conversion (journal non vide, droit HH1
--     « redeemed », événement « activation_key ») : supprimer ces traces
--     effacerait la preuve d'attribution d'un droit payé ou offert ;
--   * une opération HH1 « redeem » existe, quel que soit son état (la
--     contrainte T1 la rejetterait ; elle fait partie de la preuve T1) ;
--   * un hommage est gardé privé par la règle F1
--     (conversion_kept_private_at renseigné) : supprimer la colonne le
--     remettrait en ligne sans décision de la famille. La famille le remet
--     en ligne elle-même (11-B) avant tout retour arrière.
begin;

lock table heritage_hh1.consumptions, heritage_hh1.rights, heritage_hh1.operations,
  public.memorial_access_events, public.memorials in share mode;

do $$
begin
  if exists (select 1 from heritage_hh1.consumptions)
     or exists (select 1 from heritage_hh1.rights where state = 'redeemed')
     or exists (select 1 from public.memorial_access_events where source = 'activation_key') then
    raise exception '14-T2 rollback refused: a key has already been consumed by a Premium conversion'
      using errcode = '55000';
  end if;
  if exists (select 1 from heritage_hh1.operations where kind = 'redeem') then
    raise exception '14-T2 rollback refused: an HH1 redemption operation exists'
      using errcode = '55000';
  end if;
  if exists (select 1 from public.memorials where conversion_kept_private_at is not null) then
    raise exception '14-T2 rollback refused: a tribute is kept private by its Premium conversion'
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

drop function public.premium_conversion_core_v1(uuid, uuid, text, text, timestamptz);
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

-- T1 : réservation et projection sans consommation.
create or replace function heritage_hh1.reserve(
  op_id uuid, op_scope uuid, target_id uuid, op_kind text, request jsonb, candidate_hash text,
  expected_revision integer default null, expected_hash text default null,
  expected_expiry timestamptz default null, expected_origin text default null, replay_months integer default null
) returns heritage_hh1.operations language plpgsql set search_path = '' as $$
declare
  old_operation heritage_hh1.operations%rowtype;
  entitlement public.entitlements%rowtype;
  managed heritage_hh1.rights%rowtype;
  expiry timestamptz;
  revision integer := 0;
  v_origin text := request->>'origin';
  baseline_origin text;
begin
  if (select enabled from heritage_hh1.gate where singleton) is distinct from true then
    raise exception 'HH1 writes closed' using errcode = '42501';
  end if;
  if op_id is null or op_scope is null or target_id is null or request is null
     or jsonb_typeof(request) <> 'object' or op_kind is null
     or op_kind not in ('issue','replace','invalidate','revoke','extend')
     or request->>'actorId' is null or request->>'authorizationId' is distinct from op_scope::text
     or request->>'operationId' is distinct from op_id::text or request->>'rightId' is distinct from target_id::text
     or request->>'kind' is distinct from op_kind
     or request - array['operationId','rightId','authorizationId','actorId','kind','origin',
       'provenanceRef','offerId','policyVersion','extendUntil'] <> '{}'::jsonb then
    raise exception 'Invalid HH1 reservation' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(14101, pg_catalog.hashtext(op_scope::text));
  perform pg_catalog.pg_advisory_xact_lock(14102, pg_catalog.hashtext(target_id::text));
  select * into old_operation from heritage_hh1.operations where scope = op_scope;
  if found then
    if old_operation.id <> op_id or old_operation.right_id <> target_id or old_operation.kind <> op_kind
       or old_operation.parameters <> request then
      raise exception 'HH1 operation parameters changed' using errcode = '23505';
    end if;
    return old_operation;
  end if;
  select * into entitlement from public.entitlements where id = target_id for update;
  if op_kind = 'issue' then
    -- Only the isolated, attestation-aware replay adapter supplies this
    -- value. A backup may predate a policy used by a confirmed issuance.
    if expected_revision = 0 and replay_months is not null then
      insert into heritage_hh1.policies (origin,version,months)
        values (v_origin,(request->>'policyVersion')::integer,replay_months)
        on conflict (origin,version) do nothing;
      if not exists (select from heritage_hh1.policies p where p.origin = v_origin
          and p.version::text = request->>'policyVersion' and p.months = replay_months) then
        raise exception 'HH1 replay policy mismatch' using errcode = 'HH409';
      end if;
    end if;
    if entitlement.id is not null or v_origin is null
       or v_origin not in ('stripe_direct','paid_gift','heritage_gift','professional','administrative')
       or request->>'offerId' is null or request->>'offerId' not in ('intemporel','musulman','juif','hindou')
       or (v_origin in ('stripe_direct','paid_gift','professional') and request->>'provenanceRef' is null)
       or (v_origin in ('paid_gift','heritage_gift','professional') and not exists (
         select from heritage_hh1.policies p where p.origin = v_origin
           and p.version::text = request->>'policyVersion'))
       or (v_origin in ('stripe_direct','administrative') and request->>'policyVersion' is not null) then
      raise exception 'Invalid HH1 issuance' using errcode = '22023';
    end if;
  else
    if not found or entitlement.status <> 'available' then
      raise exception 'HH1 right unavailable' using errcode = 'HH409';
    end if;
    select * into managed from heritage_hh1.rights where id = target_id;
    expiry := managed.expires_at;
    revision := coalesce(managed.revision, 0);
    baseline_origin := coalesce(managed.origin, case when entitlement.source = 'etsy'
      then 'historical_etsy' else 'historical_unknown' end);
    if op_kind in ('replace','invalidate','extend') and entitlement.activation_key_hash is null then
      raise exception 'HH1 has no current key' using errcode = 'HH409';
    end if;
    if op_kind = 'extend' and (expiry is null or request->>'extendUntil' is null
       or (request->>'extendUntil')::timestamptz <= expiry) then
      raise exception 'HH1 requires a known expiry and a later extension' using errcode = '22023';
    end if;
    if entitlement.activation_key_hash is not null then
      insert into heritage_hh1.fingerprints values (entitlement.activation_key_hash,target_id)
        on conflict (hash) do nothing;
    end if;
  end if;
  if expected_revision is not null and
     (revision <> expected_revision or entitlement.activation_key_hash is distinct from expected_hash
       or expiry is distinct from expected_expiry or baseline_origin is distinct from expected_origin) then
    raise exception 'HH1 replay prior state mismatch' using errcode = 'HH409';
  end if;
  if candidate_hash is not null then
    perform pg_catalog.pg_advisory_xact_lock(14103, pg_catalog.hashtext(candidate_hash));
  end if;
  if (op_kind in ('issue','replace')) <> (candidate_hash is not null)
     or candidate_hash is not null and exists (
       select from public.entitlements where activation_key_hash = candidate_hash) then
    raise exception 'Invalid or reused HH1 fingerprint' using errcode = '23505';
  end if;
  if candidate_hash is not null then
    insert into heritage_hh1.fingerprints values (candidate_hash,target_id);
  end if;
  insert into heritage_hh1.operations
    (id,scope,right_id,kind,parameters,prior_hash,prior_expiry,prior_revision,prior_origin,next_hash)
    values (op_id,op_scope,target_id,op_kind,request,entitlement.activation_key_hash,expiry,revision,baseline_origin,candidate_hash)
    returning * into old_operation;
  return old_operation;
end
$$;

create or replace function heritage_hh1.project(
  op_id uuid, generation integer, attestation_digest text, accepted boolean,
  decided timestamptz, expires timestamptz
) returns text language plpgsql set search_path = '' as $$
declare
  op heritage_hh1.operations%rowtype;
  entitlement public.entitlements%rowtype;
  prior heritage_hh1.rights%rowtype;
  policy heritage_hh1.policies%rowtype;
  effective_expiry timestamptz;
  effective_hash text;
  effective_state text := 'available';
begin
  if (select enabled from heritage_hh1.gate where singleton) is distinct from true then
    raise exception 'HH1 writes closed' using errcode = '42501';
  end if;
  if attestation_digest is null or attestation_digest !~ '^[0-9a-f]{64}$'
     or decided is null or generation is null or accepted is null then
    raise exception 'Invalid HH1 decision' using errcode = '22023';
  end if;
  select * into strict op from heritage_hh1.operations where id = op_id;
  perform pg_catalog.pg_advisory_xact_lock(14102, pg_catalog.hashtext(op.right_id::text));
  select * into entitlement from public.entitlements where id = op.right_id for update;
  select * into strict op from heritage_hh1.operations where id = op_id for update;
  if op.state <> 'reserved' then
    if op.proof_digest = attestation_digest then return op.state; end if;
    raise exception 'HH1 decision divergence' using errcode = 'HH409';
  end if;
  if generation <> op.authority_generation then
    raise exception 'HH1 stale decision' using errcode = 'HH409';
  end if;
  if not accepted then
    update heritage_hh1.operations set state='cancelled',proof_digest=attestation_digest,decided_at=decided where id=op_id;
    return 'cancelled';
  end if;

  if op.kind = 'issue' then
    if entitlement.id is not null then raise exception 'HH1 target already exists' using errcode = 'HH409'; end if;
    select * into policy from heritage_hh1.policies
      where origin = op.parameters->>'origin' and version::text = op.parameters->>'policyVersion';
    if found then effective_expiry := ((decided at time zone 'UTC') + make_interval(months => policy.months)) at time zone 'UTC'; end if;
    effective_hash := op.next_hash;
  else
    select * into prior from heritage_hh1.rights where id = op.right_id;
    if entitlement.status is distinct from 'available'
       or entitlement.activation_key_hash is distinct from op.prior_hash
       or coalesce(prior.revision,0) <> op.prior_revision or prior.expires_at is distinct from op.prior_expiry
       or coalesce(prior.origin, case when entitlement.source='etsy' then 'historical_etsy' else 'historical_unknown' end)
         is distinct from op.prior_origin then
      raise exception 'HH1 projection prior state mismatch' using errcode = 'HH409';
    end if;
    effective_expiry := case when op.kind = 'extend' then (op.parameters->>'extendUntil')::timestamptz else op.prior_expiry end;
    if op.kind = 'extend' and effective_expiry <= decided then
      raise exception 'HH1 extension already expired' using errcode = 'HH409';
    end if;
    if op.kind = 'replace' and decided >= op.prior_expiry then
      raise exception 'HH1 replacement expired' using errcode = 'HH409';
    end if;
    effective_hash := case when op.kind = 'extend' then op.prior_hash else op.next_hash end;
    if op.kind = 'revoke' then effective_state := 'revoked'; end if;
  end if;
  if expires is distinct from effective_expiry then
    raise exception 'HH1 decision expiry mismatch' using errcode = 'HH409';
  end if;

  update heritage_hh1.operations set state='applied',proof_digest=attestation_digest,decided_at=decided where id=op_id;
  if op.kind = 'issue' then
    insert into public.entitlements(id,source,offer_id,status,access_level,activation_key_hash,created_at)
      values(op.right_id,'direct',op.parameters->>'offerId','available','complet',effective_hash,decided);
    insert into heritage_hh1.rights values (op.right_id,op.parameters->>'origin',
      (op.parameters->>'provenanceRef')::uuid,policy.version,decided,effective_expiry,1,effective_hash,effective_state);
  else
    insert into heritage_hh1.rights values (op.right_id,op.prior_origin,
      prior.provenance_ref,prior.policy_version,coalesce(prior.issued_at,entitlement.created_at),
      effective_expiry,op.prior_revision+1,effective_hash,effective_state)
      on conflict (id) do update set expires_at=excluded.expires_at,revision=excluded.revision,
        current_hash=excluded.current_hash,state=excluded.state;
    update public.entitlements set status=effective_state,activation_key_hash=effective_hash where id=op.right_id;
  end if;
  return 'applied';
end
$$;

revoke all on all functions in schema heritage_hh1 from public, anon, authenticated, service_role;

-- 11-C : visibilité publique sans l'état F1.
create or replace function public.memorial_publicly_visible_v1(p_memorial_id uuid, p_now timestamptz)
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select m.permanently_deleted_at is null and m.voluntarily_withdrawn_at is null
      and public.memorial_publication_entitled_v1(m,p_now)
    from public.memorials m where m.id=p_memorial_id
  ),false);
$$;
revoke all on function public.memorial_publicly_visible_v1(uuid,timestamptz)
  from public, anon, authenticated, service_role;

-- 13-L1 : retrait et remise en ligne volontaires sans l'état F1.
create or replace function public.set_memorial_withdrawal_v1(
  p_memorial_id uuid,
  p_owner_id uuid,
  p_auth_user_id uuid,
  p_withdraw boolean,
  p_expected_revision bigint
)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  m public.memorials%rowtype;
  v_now timestamptz;
begin
  if p_memorial_id is null or p_owner_id is null or p_auth_user_id is null
     or p_withdraw is null or p_expected_revision is null or p_expected_revision < 0 then
    return 'refused';
  end if;

  -- Same serialization point as 08-C, first publication and Premium upgrade.
  -- No owner, entitlement, draft, snapshot, or media write is required.
  select * into m from public.memorials
   where id = p_memorial_id and owner_id = p_owner_id
   for update;
  if not found or not exists (
    select 1 from public.owners o where o.id = m.owner_id and o.auth_user_id = p_auth_user_id
  ) or m.status <> 'published' or m.first_published_at is null then
    return 'refused';
  end if;

  v_now := clock_timestamp();
  if not p_withdraw and not public.memorial_publication_entitled_v1(m, v_now) then
    return 'expired';
  end if;

  if m.publication_visibility_revision <> p_expected_revision then
    if m.publication_visibility_revision - 1 = p_expected_revision
       and (m.voluntarily_withdrawn_at is not null) = p_withdraw then
      return 'confirmed';
    end if;
    return 'refused';
  end if;
  if (m.voluntarily_withdrawn_at is not null) = p_withdraw then
    return 'confirmed';
  end if;

  if p_withdraw and not public.memorial_publication_entitled_v1(m, v_now) then
    return 'expired';
  end if;

  -- 08-C also locks the parent before updating the snapshot. Verify the
  -- existing public version and its required Hero without reading the draft.
  if not p_withdraw and (
    m.slug is null or m.slug !~ '^[0-9a-f]{12,64}$'
    or m.language is null or m.language not in ('fr', 'en', 'es')
    or m.skin_id not in ('intemporel', 'epure')
    or m.skin_variant is null or m.skin_variant not in ('light', 'dark')
    or not exists (
      select 1 from public.memorial_published_snapshots s
      join public.media photo
        on photo.memorial_id = s.memorial_id and photo.owner_id = m.owner_id
       and photo.id::text = s.content #>> '{hero,photo,mediaId}'
       and photo.media_type = 'photo' and photo.purpose = 'hero' and photo.status = 'ready'
      cross join lateral (select s.content #> '{hero,photo,crop}' as crop) hero
      where s.memorial_id = m.id and s.published_at >= m.first_published_at
        and s.skin_id in ('intemporel', 'epure')
        and jsonb_typeof(s.content) = 'object'
        and jsonb_typeof(s.content -> 'hero') = 'object'
        and s.content #>> '{guidedFlow,T08,status}' = 'completed'
        and jsonb_typeof(s.content #> '{hero,displayName}') = 'string'
        and nullif(btrim(s.content #>> '{hero,displayName}'), '') is not null
        and case
          when jsonb_typeof(hero.crop -> 'focalX') = 'number'
            and jsonb_typeof(hero.crop -> 'focalY') = 'number'
            and jsonb_typeof(hero.crop -> 'zoom') = 'number'
          then (hero.crop ->> 'focalX')::numeric between 0 and 1
            and (hero.crop ->> 'focalY')::numeric between 0 and 1
            and (hero.crop ->> 'zoom')::numeric > 0
          else false
        end
    )
  ) then
    return 'refused';
  end if;

  update public.memorials
     set voluntarily_withdrawn_at = case when p_withdraw then v_now else null end,
         publication_visibility_revision = publication_visibility_revision + 1
   where id = m.id;
  return 'confirmed';
end;
$$;
revoke all on function public.set_memorial_withdrawal_v1(uuid, uuid, uuid, boolean, bigint) from public, anon, authenticated, service_role;
grant execute on function public.set_memorial_withdrawal_v1(uuid, uuid, uuid, boolean, bigint) to service_role;

alter table public.memorials drop constraint memorials_conversion_kept_private_coherent;
alter table public.memorials drop column conversion_kept_private_at;

drop table heritage_hh1.consumptions;
drop function heritage_hh1.immutable_consumption();
drop index heritage_hh1.hh1_pending_redeem_memorial;

alter table heritage_hh1.operations drop constraint operations_kind_check;
alter table heritage_hh1.operations
  add constraint operations_kind_check check (kind in ('issue','replace','invalidate','revoke','extend'));

alter table heritage_hh1.rights drop constraint rights_state_check;
alter table heritage_hh1.rights
  add constraint rights_state_check check (state in ('available', 'revoked'));

notify pgrst, 'reload schema';

commit;
