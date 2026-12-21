-- S2-A lot 1. V1 validated by QG: Supabase decides, independent journal
-- records proof. Existing T1 records remain valid; no historical backfill.
begin;

alter table public.entitlements
  add column consumption_operation_id uuid unique,
  add column consumption_operation jsonb,
  add column consumption_result jsonb,
  add constraint entitlements_s2_operation_coherent check (
    (consumption_operation_id is null and consumption_operation is null and consumption_result is null)
    or (consumption_operation_id is not null and consumption_operation is not null
        and consumption_result is not null and status = 'redeemed')
  );

create function public.guard_entitlement_journal_operation_v1()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.consumption_operation_id is not null then
      raise exception 'journal consumption is server managed' using errcode = '23514';
    end if;
  elsif row(new.consumption_operation_id, new.consumption_operation, new.consumption_result)
        is distinct from row(old.consumption_operation_id, old.consumption_operation, old.consumption_result) then
    if old.consumption_operation_id is not null or current_user <>
       (select pg_catalog.pg_get_userbyid(c.relowner) from pg_catalog.pg_class c where c.oid = tg_relid) then
      raise exception 'journal consumption is immutable' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_entitlement_journal_operation_v1() from public, anon, authenticated, service_role;
create trigger entitlements_guard_journal_operation
  before insert or update of consumption_operation_id, consumption_operation, consumption_result
  on public.entitlements for each row execute function public.guard_entitlement_journal_operation_v1();

alter table heritage_hh1.consumptions
  add column journal_operation jsonb,
  add column journal_result jsonb,
  add constraint consumptions_s2_operation_coherent check (
    (journal_operation is null) = (journal_result is null)
  );
-- The original anonymous CHECK is identified by its exact expression,
-- independently of the generated constraint name on an installed database.
do $$
declare
  v_constraint text;
begin
  select c.conname into strict v_constraint
    from pg_catalog.pg_constraint c
   where c.conrelid = 'heritage_hh1.consumptions'::regclass
     and c.contype = 'c'
     and pg_catalog.pg_get_constraintdef(c.oid) = 'CHECK (((operation_id IS NOT NULL) = managed))';
  execute format('alter table heritage_hh1.consumptions drop constraint %I', v_constraint);
end;
$$;
alter table heritage_hh1.consumptions
  add constraint consumptions_s2_authority check (
    (journal_operation is null and (operation_id is not null) = managed)
    or (journal_operation is not null and operation_id is null)
  );

alter table public.memorial_access_events
  add column recovery_incident uuid,
  add column restored_term jsonb,
  add column recovery_transaction xid8,
  drop constraint memorial_access_events_event_check,
  add constraint memorial_access_events_event_check check (event in (
    'free.created', 'free.window_opened', 'free.anchored', 'free.anchored_without_window',
    'free.first_published', 'free.waiver_used', 'access.upgraded', 'restored_from_journal')),
  add constraint memorial_access_events_recovery_coherent check (
    (event = 'restored_from_journal') = (recovery_incident is not null)
    and (restored_term is null or event = 'restored_from_journal')
    and (restored_term is null) = (recovery_transaction is null)
  );

-- Internal redemption variant of the historical activation RPC.
-- Caller already owns the entitlement lock and has checked eligibility.
create function public.redeem_entitlement_insert_v2(
  p_entitlement_id uuid, p_owner_id uuid, p_memorial_type text, p_skin_id text,
  p_skin_variant text, p_memorial_id uuid, p_at timestamptz
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_memorial uuid;
begin
  update public.entitlements
     set status = 'redeemed', owner_id = p_owner_id, redeemed_at = p_at
   where id = p_entitlement_id and status = 'available';
  if not found then
    raise exception 'entitlement no longer available' using errcode = 'HH409';
  end if;
  insert into public.memorials (id, owner_id, entitlement_id, memorial_type, skin_id, skin_variant)
  values (p_memorial_id, p_owner_id, p_entitlement_id, p_memorial_type, p_skin_id, p_skin_variant)
  returning id into v_memorial;
  return v_memorial;
end;
$$;
revoke all on function public.redeem_entitlement_insert_v2(uuid, uuid, text, text, text, uuid, timestamptz)
  from public, anon, authenticated, service_role;

-- The private result is captured during consumption so a later publication
-- cannot change the response of the original operation.
create function public.consume_activation_key_v2(
  p_operation_id uuid, p_entitlement_id uuid, p_key_hash text, p_owner_id uuid,
  p_target text, p_memorial_id uuid, p_memorial_type text, p_skin_id text,
  p_skin_variant text, p_at timestamptz, p_recovery_incident uuid
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  e public.entitlements%rowtype;
  m public.memorials%rowtype;
  r heritage_hh1.rights%rowtype;
  c heritage_hh1.consumptions%rowtype;
  v_operation jsonb;
  v_existing jsonb;
  v_result jsonb;
  v_now timestamptz;
  v_refusal text;
  v_outcome text := 'converted';
  v_held_reason text;
  v_conversion text;
begin
  if p_at is not null and p_recovery_incident is null then
    raise exception 'recovery incident required for dated consumption' using errcode = '22023';
  end if;
  if p_operation_id is null then
    raise exception 'invalid journal consumption request' using errcode = '22023';
  end if;
  -- The S2 Supabase adapter maps the SQL argument names without p_.
  v_operation := jsonb_build_object(
    'operation_id', p_operation_id, 'entitlement_id', p_entitlement_id, 'key_hash', p_key_hash,
    'owner_id', p_owner_id, 'target', p_target, 'memorial_id', p_memorial_id,
    'memorial_type', p_memorial_type, 'skin_id', p_skin_id, 'skin_variant', p_skin_variant);

  -- The operation lock also covers the case of one operation ID presented
  -- simultaneously with two different entitlement IDs.
  perform pg_catalog.pg_advisory_xact_lock(14104, pg_catalog.hashtext(p_operation_id::text));
  perform pg_catalog.pg_advisory_xact_lock(14102, pg_catalog.hashtext(p_entitlement_id::text));
  select * into e from public.entitlements where id = p_entitlement_id for update;
  select x.consumption_operation, x.consumption_result into v_existing, v_result
    from public.entitlements x where x.consumption_operation_id = p_operation_id;
  if not found then
    select x.journal_operation, x.journal_result into v_existing, v_result
      from heritage_hh1.consumptions x where x.attempt_id = p_operation_id;
    if found and v_existing is null then
      return '{"kind":"operation_mismatch"}';
    end if;
  end if;
  if v_existing is not null then
    if v_existing <> v_operation then return '{"kind":"operation_mismatch"}'; end if;
    return v_result;
  end if;
  if p_entitlement_id is null or p_owner_id is null or p_memorial_id is null
     or p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$'
     or p_target is null or p_target not in ('activate', 'convert')
     or (p_target = 'activate' and (p_memorial_type is null or p_skin_id is null or p_skin_variant is null))
     or (p_target = 'convert' and coalesce(p_memorial_type, p_skin_id, p_skin_variant) is not null) then
    raise exception 'invalid journal consumption request' using errcode = '22023';
  end if;
  if e.id is null then
    return '{"kind":"refused","reason":"entitlement_not_found"}';
  end if;
  select * into c from heritage_hh1.consumptions where entitlement_id = e.id;
  if e.status = 'redeemed' or c.entitlement_id is not null
     or exists (select 1 from public.memorials x where x.entitlement_id = e.id) then
    return '{"kind":"consumed_by_other"}';
  end if;
  if e.status = 'revoked' then
    return '{"kind":"refused","reason":"entitlement_not_available:revoked"}';
  end if;
  if e.status <> 'available' or e.access_level <> 'complet' then
    raise exception 'unsupported entitlement state' using errcode = 'HH409';
  end if;
  if e.activation_key_hash is distinct from p_key_hash then
    return '{"kind":"refused","reason":"activation_key_superseded"}';
  end if;
  select * into r from heritage_hh1.rights where id = e.id;
  if (r.id is not null and (r.state <> e.status or r.current_hash is distinct from e.activation_key_hash))
     or exists (select 1 from heritage_hh1.operations o where o.right_id = e.id and o.state = 'reserved') then
    raise exception 'existing HH1 operation or state requires resolution' using errcode = 'HH409';
  end if;
  select * into m from public.memorials where id = p_memorial_id for update;
  v_now := least(coalesce(p_at, clock_timestamp()), clock_timestamp());
  if r.expires_at is not null and v_now >= r.expires_at then
    return '{"kind":"refused","reason":"activation_key_expired"}';
  end if;
  if p_target = 'activate' then
    if m.id is not null or exists (
      select 1 from public.memorial_deletion_tombstones t where t.memorial_id = p_memorial_id
    ) then
      return '{"kind":"refused","reason":"target_not_eligible"}';
    end if;
    if not exists (select 1 from public.owners o where o.id = p_owner_id) then
      return '{"kind":"refused","reason":"target_not_eligible"}';
    end if;
  else
    if m.id is null or m.owner_id is distinct from p_owner_id
       or m.status = 'archived' or m.permanently_deleted_at is not null
       or not public.memorial_conversion_recoverable_v1(m, v_now) then
      return '{"kind":"refused","reason":"target_not_eligible"}';
    end if;
    if m.access_level = 'complet' then
      if r.id is null then return '{"kind":"refused","reason":"target_already_complete"}'; end if;
      v_outcome := 'held';
      v_held_reason := 'already_premium';
    else
      -- Reuse the pre-existing eligibility checks (including payment,
      -- deletion and verified email). Unknown/temporary refusals keep the
      -- independent claim pending rather than releasing it.
      v_refusal := public.premium_key_conversion_check_v1(p_owner_id, p_memorial_id, p_key_hash, v_now)->>'outcome';
      if v_refusal <> 'eligible' then
        raise exception 'conversion eligibility unresolved: %', v_refusal using errcode = 'HH409';
      end if;
      v_conversion := public.premium_conversion_core_v1(
        p_memorial_id, p_owner_id, 'activation_key', 'key:' || e.id, v_now);
      if v_conversion <> 'upgraded' then
        raise exception 'conversion diverged: %', v_conversion using errcode = 'HH409';
      end if;
    end if;
  end if;

  if r.id is not null then
    update heritage_hh1.rights set state = 'redeemed', revision = revision + 1 where id = r.id;
  end if;
  if p_target = 'activate' then
    perform public.redeem_entitlement_insert_v2(e.id, p_owner_id, p_memorial_type,
      p_skin_id, p_skin_variant, p_memorial_id, v_now);
  else
    update public.entitlements set status = 'redeemed', owner_id = p_owner_id, redeemed_at = v_now
     where id = e.id;
  end if;
  select * into strict m from public.memorials where id = p_memorial_id;
  v_result := jsonb_build_object(
    'kind', 'consumed', 'result', v_outcome, 'operation', v_operation,
    'memorial_id', m.id, 'at', v_now, 'first_published_at', m.first_published_at,
    'complete_started_at', m.complete_started_at, 'complete_until', m.complete_until);
  if p_target = 'activate' then
    update public.entitlements set consumption_operation_id = p_operation_id,
      consumption_operation = v_operation, consumption_result = v_result where id = e.id;
  else
    insert into heritage_hh1.consumptions
      (entitlement_id, memorial_id, owner_id, attempt_id, key_hash, managed, origin,
       key_expires_at, consumed_at, outcome, held_reason, journal_operation, journal_result)
    values (e.id, m.id, p_owner_id, p_operation_id, p_key_hash, r.id is not null,
      coalesce(r.origin, case when e.source = 'etsy' then 'historical_etsy' else 'historical_unknown' end),
      r.expires_at, v_now, v_outcome, v_held_reason, v_operation, v_result);
  end if;
  if p_at is not null then
    insert into public.memorial_access_events
      (memorial_id, owner_id, event, to_level, source, external_reference, recovery_incident)
    values (m.id, p_owner_id, 'restored_from_journal', m.access_level, 'journal_recovery',
      'key:' || p_operation_id, p_recovery_incident);
  end if;
  return v_result;
end;
$$;
revoke all on function public.consume_activation_key_v2(uuid, uuid, text, uuid, text, uuid, text, text, text, timestamptz, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.consume_activation_key_v2(uuid, uuid, text, uuid, text, uuid, text, text, text, timestamptz, uuid)
  to service_role;

create function public.read_entitlement_journal_state_v1(p_entitlement_id uuid)
returns table (status text, activation_key_hash text, consumption_operation_id uuid,
  memorial_id uuid, consumed_at timestamptz, memorial_permanently_deleted_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select e.status, e.activation_key_hash, coalesce(e.consumption_operation_id, c.attempt_id),
    m.id, coalesce(c.consumed_at, e.redeemed_at), m.permanently_deleted_at
  from public.entitlements e
  left join heritage_hh1.consumptions c on c.entitlement_id = e.id
  left join public.memorials m on m.id = c.memorial_id
    or (c.entitlement_id is null and m.entitlement_id = e.id)
  where e.id = p_entitlement_id;
$$;
revoke all on function public.read_entitlement_journal_state_v1(uuid) from public, anon, authenticated, service_role;
grant execute on function public.read_entitlement_journal_state_v1(uuid) to service_role;

create function public.read_premium_access_event_v1(p_source text, p_external_reference text)
returns table (memorial_id uuid, owner_id uuid, at timestamptz,
  first_published_at timestamptz, complete_started_at timestamptz, complete_until timestamptz)
language sql stable security definer set search_path = ''
as $$
  select ev.memorial_id, ev.owner_id, ev.created_at, m.first_published_at,
    m.complete_started_at, m.complete_until
  from public.memorial_access_events ev join public.memorials m on m.id = ev.memorial_id
  where ev.event = 'access.upgraded' and ev.source = p_source and ev.external_reference = p_external_reference;
$$;
revoke all on function public.read_premium_access_event_v1(text, text) from public, anon, authenticated, service_role;
grant execute on function public.read_premium_access_event_v1(text, text) to service_role;

create function public.replay_premium_grant_v1(
  p_memorial_id uuid, p_owner_id uuid, p_source text, p_external_reference text,
  p_at timestamptz, p_recovery_incident uuid
) returns text language plpgsql security definer set search_path = ''
as $$
declare
  m public.memorials%rowtype;
  ev public.memorial_access_events%rowtype;
  v_outcome text;
  v_now timestamptz;
begin
  if p_at is not null and p_recovery_incident is null then
    raise exception 'recovery incident required for dated grant' using errcode = '22023';
  end if;
  if p_memorial_id is null or p_owner_id is null or p_source is null
     or p_source not in ('direct_payment', 'admin')
     or nullif(btrim(p_external_reference), '') is null then
    raise exception 'invalid journal grant request' using errcode = '22023';
  end if;
  select * into m from public.memorials where id = p_memorial_id for update;
  select * into ev from public.memorial_access_events x
    where x.source = p_source and x.external_reference = p_external_reference;
  if found then
    if ev.memorial_id <> p_memorial_id or ev.owner_id <> p_owner_id then
      return 'operation_mismatch';
    end if;
    return 'already_applied';
  end if;
  if m.id is null or m.owner_id <> p_owner_id or m.permanently_deleted_at is not null
     or m.status = 'archived' or m.access_level = 'complet' then
    return 'refused';
  end if;
  v_now := least(coalesce(p_at, clock_timestamp()), clock_timestamp());
  begin
    v_outcome := public.premium_conversion_core_v1(p_memorial_id, p_owner_id, p_source, p_external_reference, v_now);
  exception when sqlstate 'HD409' then
    select * into ev from public.memorial_access_events x
      where x.source = p_source and x.external_reference = p_external_reference;
    if found and (ev.memorial_id <> p_memorial_id or ev.owner_id <> p_owner_id) then
      return 'operation_mismatch';
    end if;
    raise;
  end;
  if v_outcome <> 'upgraded' then
    select * into ev from public.memorial_access_events x
      where x.source = p_source and x.external_reference = p_external_reference;
    if found then
      if ev.memorial_id = p_memorial_id and ev.owner_id = p_owner_id then
        return 'already_applied';
      end if;
      return 'operation_mismatch';
    end if;
    return 'refused';
  end if;
  if p_at is not null then
    insert into public.memorial_access_events
      (memorial_id, owner_id, event, to_level, source, external_reference, recovery_incident)
    values (m.id, p_owner_id, 'restored_from_journal', 'complet',
      'journal_recovery', p_source || ':' || p_external_reference, p_recovery_incident);
  end if;
  return 'applied';
end;
$$;
revoke all on function public.replay_premium_grant_v1(uuid, uuid, text, text, timestamptz, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.replay_premium_grant_v1(uuid, uuid, text, text, timestamptz, uuid) to service_role;

-- The existing term trigger remains the sole calculator. The exceptional
-- branch is authorized by the private event inserted in the same transaction
-- by restore_premium_term_v1. No caller-supplied session variable is trusted.
create or replace function public.set_memorial_complete_term_v1()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  v_start timestamptz;
begin
  if tg_op = 'INSERT' then
    if new.complete_started_at is not null or new.complete_until is not null
       or new.complete_recovery_until is not null or new.complete_archive_until is not null
       or new.complete_pending_publication then
      raise exception 'premium term is server managed' using errcode = '23514';
    end if;
    return new;
  end if;

  if row(new.complete_started_at, new.complete_until, new.complete_recovery_until,
         new.complete_archive_until, new.complete_pending_publication)
     is distinct from
     row(old.complete_started_at, old.complete_until, old.complete_recovery_until,
         old.complete_archive_until, old.complete_pending_publication) then
    if old.access_level = 'complet' and new.access_level = old.access_level
       and old.complete_started_at is null and new.complete_started_at is not null
       and new.first_published_at is not null and new.status = old.status
       and (old.first_published_at is null or new.first_published_at = old.first_published_at)
       and new.complete_until = ((new.complete_started_at at time zone 'UTC') + interval '10 years') at time zone 'UTC'
       and new.complete_started_at >= new.first_published_at
       and new.complete_recovery_until is not distinct from old.complete_recovery_until
       and new.complete_archive_until is not distinct from old.complete_archive_until
       and new.complete_pending_publication = old.complete_pending_publication
       and exists (
         select 1 from public.memorial_access_events ev
         where ev.memorial_id = new.id and ev.event = 'restored_from_journal'
           and ev.restored_term = jsonb_build_object('first_published_at', new.first_published_at,
             'complete_started_at', new.complete_started_at, 'complete_until', new.complete_until)
           and ev.recovery_transaction = pg_catalog.pg_current_xact_id()
       ) then
      v_start := new.complete_started_at;
    else
      raise exception 'premium term is server managed' using errcode = '23514';
    end if;
  end if;

  if new.access_level <> 'complet' or old.complete_started_at is not null then
    return new;
  end if;

  if v_start is not null then
    -- Dated restoration authorized by the incident proof above.
    null;
  elsif old.access_level = 'avis' then
    if old.status = 'published' then
      v_start := new.access_level_changed_at;
      if v_start is null then
        raise exception 'published upgrade requires an upgrade timestamp' using errcode = '23514';
      end if;
    else
      new.complete_pending_publication := true;
    end if;
  elsif new.status = 'published' and old.status <> 'published'
      and (old.first_published_at is null or old.complete_pending_publication) then
    if old.first_published_at is null then
      v_start := new.first_published_at;
    else
      select s.published_at into v_start
        from public.memorial_published_snapshots s where s.memorial_id = new.id;
    end if;
    if v_start is null then
      raise exception 'premium publication requires a publication timestamp' using errcode = '23514';
    end if;
  end if;

  if v_start is not null then
    new.complete_pending_publication := false;
    new.complete_started_at := v_start;
    new.complete_until := ((v_start at time zone 'UTC') + interval '10 years') at time zone 'UTC';
    new.complete_recovery_until := ((new.complete_until at time zone 'UTC') + interval '3 months') at time zone 'UTC';
    new.complete_archive_until := ((new.complete_recovery_until at time zone 'UTC') + interval '12 months') at time zone 'UTC';
  end if;
  return new;
end;
$$;
revoke all on function public.set_memorial_complete_term_v1() from public, anon, authenticated, service_role;

create function public.restore_premium_term_v1(
  p_memorial_id uuid, p_first_published_at timestamptz, p_complete_started_at timestamptz,
  p_complete_until timestamptz, p_recovery_incident uuid
) returns text language plpgsql security definer set search_path = ''
as $$
declare
  m public.memorials%rowtype;
begin
  if p_recovery_incident is null then
    raise exception 'recovery incident required for term restoration' using errcode = '22023';
  end if;
  if p_memorial_id is null or p_first_published_at is null or p_complete_started_at is null
     or p_complete_until is null or not isfinite(p_first_published_at) or not isfinite(p_complete_started_at)
     or p_complete_started_at < p_first_published_at
     or p_complete_until <> ((p_complete_started_at at time zone 'UTC') + interval '10 years') at time zone 'UTC' then
    return 'refused';
  end if;
  select * into m from public.memorials where id = p_memorial_id for update;
  if not found or m.permanently_deleted_at is not null or m.status = 'archived' or m.access_level <> 'complet' then
    return 'refused';
  end if;
  if row(m.first_published_at, m.complete_started_at, m.complete_until)
     is not distinct from row(p_first_published_at, p_complete_started_at, p_complete_until) then
    return 'already_equal';
  end if;
  if m.complete_started_at is not null or m.complete_until is not null
     or (m.first_published_at is not null and m.first_published_at <> p_first_published_at) then
    return 'divergent';
  end if;
  if p_complete_started_at > clock_timestamp() then
    return 'refused';
  end if;
  insert into public.memorial_access_events
    (memorial_id, owner_id, event, to_level, source, external_reference, recovery_incident, restored_term,
      recovery_transaction)
  values (m.id, m.owner_id, 'restored_from_journal', 'complet', 'journal_recovery',
    'term:' || m.id, p_recovery_incident, jsonb_build_object(
      'first_published_at', p_first_published_at, 'complete_started_at', p_complete_started_at,
      'complete_until', p_complete_until), pg_catalog.pg_current_xact_id());
  update public.memorials set first_published_at = p_first_published_at,
    complete_started_at = p_complete_started_at, complete_until = p_complete_until
  where id = m.id;
  return 'restored';
end;
$$;
revoke all on function public.restore_premium_term_v1(uuid, timestamptz, timestamptz, timestamptz, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.restore_premium_term_v1(uuid, timestamptz, timestamptz, timestamptz, uuid)
  to service_role;

-- C4: keep all existing incompatibility checks, while allowing a confirmed
-- partial refund. A full refund or any pending refund still prevents grant.
create or replace function public.commerce_payment_incompatibility_v1(p_order_id uuid)
returns text language plpgsql stable security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
  p public.commerce_payments%rowtype;
begin
  select * into o from public.commerce_orders where id = p_order_id;
  select * into p from public.commerce_payments x where x.order_id = o.id and x.role = 'primary';
  if o.payment_state <> 'paid' or p.id is null or p.amount_cents <= 0 then
    return 'no_payment';
  end if;
  if p.currency <> o.currency then
    return 'currency_mismatch';
  end if;
  if exists (select 1 from public.commerce_financial_objects f
              where f.payment_id = p.id and f.object_kind = 'dispute' and f.status = 'lost') then
    return 'dispute_lost';
  end if;
  if exists (select 1 from public.commerce_financial_objects f
              where f.payment_id = p.id and f.object_kind = 'dispute'
                and f.status in ('warning_needs_response', 'warning_under_review', 'needs_response', 'under_review',
                             'appeal_needs_response', 'appeal_under_review')) then
    return 'disputed';
  end if;
  if p.amount_refunded >= p.amount_cents or p.amount_refund_pending > 0 then
    return 'refund_recorded';
  end if;
  if p.amount_cents < o.unit_amount_cents - coalesce(o.amount_discount, 0) then
    return 'insufficient_payment';
  end if;
  return null;
end;
$$;
revoke all on function public.commerce_payment_incompatibility_v1(uuid) from public, anon, authenticated, service_role;

alter table public.commerce_incidents
  drop constraint commerce_incidents_incident_type_check,
  add constraint commerce_incidents_incident_type_check check (incident_type in (
    'deleted_memorial_payment', 'duplicate_payment', 'payment_mismatch', 'unauthorized_discount',
    'no_payment_required', 'upgrade_refused', 'late_payment_correction', 'session_conflict',
    'orphan_session', 'creation_unresolved', 'event_unprocessable', 'dispute_opened',
    'refund_recorded', 'financial_mismatch', 'excess_payment', 'financial_incompatibility',
    'premium_journal_anomaly'));

create or replace function public.commerce_open_incident_v2(
  p_environment text, p_type text, p_subject text, p_order_id uuid, p_memorial_id uuid, p_stripe_ref text,
  p_payment_id uuid
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_priority text;
  v_blocks boolean;
  v_action text;
  v_id uuid;
begin
  select c.priority, c.blocks, c.action into v_priority, v_blocks, v_action
    from (values
      ('deleted_memorial_payment',  'P1', true,  'refund_full_payment'),
      ('duplicate_payment',         'P2', true,  'refund_full_payment'),
      ('excess_payment',            'P2', true,  'refund_full_payment'),
      ('payment_mismatch',          'P2', true,  'verify_payment'),
      ('unauthorized_discount',     'P2', true,  'verify_payment'),
      ('no_payment_required',       'P2', true,  'verify_payment'),
      ('upgrade_refused',           'P2', true,  'verify_payment'),
      ('financial_incompatibility', 'P2', true,  'verify_payment'),
      ('late_payment_correction',   'P3', false, 'none'),
      ('session_conflict',          'P1', true,  'investigate'),
      ('orphan_session',            'P1', false, 'investigate'),
      ('creation_unresolved',       'P2', false, 'investigate'),
      ('event_unprocessable',       'P2', false, 'investigate'),
      ('dispute_opened',            'P1', false, 'review_dispute'),
      ('refund_recorded',           'P3', false, 'review_refund'),
      ('financial_mismatch',        'P2', false, 'investigate'),
      ('premium_journal_anomaly',   'P1', true,  'investigate')
    ) as c(kind, priority, blocks, action)
   where c.kind = p_type;
  if not found then
    raise exception 'unknown commerce incident type' using errcode = '22023';
  end if;
  insert into public.commerce_incidents
    (environment, incident_type, subject_ref, order_id, memorial_id, priority, blocks_new_checkout,
     recommended_action, stripe_ref, payment_id)
  values (p_environment, p_type, p_subject, p_order_id, p_memorial_id, v_priority, v_blocks, v_action, p_stripe_ref, p_payment_id)
  on conflict (environment, incident_type, subject_ref) do nothing
  returning id into v_id;
  if v_id is null then
    select i.id into v_id from public.commerce_incidents i
     where i.environment = p_environment and i.incident_type = p_type and i.subject_ref = p_subject;
  end if;
  return v_id;
end;
$$;
revoke all on function public.commerce_open_incident_v2(text, text, text, uuid, uuid, text, uuid)
  from public, anon, authenticated, service_role;

-- PO 21/12/2026: only the journal anomaly can be opened via this new RPC.
-- The original seven-argument financial function remains private.
create function public.open_premium_journal_anomaly_v1(
  p_environment text, p_subject text, p_memorial_id uuid
) returns uuid language plpgsql security definer set search_path = ''
as $$
begin
  if p_environment is null or p_environment not in ('test', 'live')
     or p_subject is null or p_subject !~ '^[A-Za-z0-9_:-]{1,255}$'
     or (p_memorial_id is not null and not exists (
       select 1 from public.memorials m where m.id = p_memorial_id
     )) then
    raise exception 'invalid premium journal anomaly' using errcode = '22023';
  end if;
  return public.commerce_open_incident_v2(p_environment, 'premium_journal_anomaly',
    p_subject, null, p_memorial_id, null, null);
end;
$$;
revoke all on function public.open_premium_journal_anomaly_v1(text, text, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.open_premium_journal_anomaly_v1(text, text, uuid) to service_role;

notify pgrst, 'reload schema';
commit;
