-- CANDIDATE 10-C.4-B — noyau financier des remboursements.
-- Horodatage À REVALIDER avant intégration GitHub (chantier Épure parallèle).
-- Aucune conséquence sur les droits, le cycle de vie ou la collection.

begin;

alter table public.commerce_settings
  add column refunds_enabled boolean not null default false,
  add column refund_idempotency_retention interval not null default interval '24 hours',
  add column refund_idempotency_safety_margin interval not null default interval '1 hour',
  add constraint commerce_settings_refund_idempotency_window check (
    refund_idempotency_retention >= interval '24 hours'
    and refund_idempotency_safety_margin > interval '0'
    and refund_idempotency_safety_margin < refund_idempotency_retention
  );

comment on column public.commerce_settings.refunds_enabled is
  '10-C.4-B. Garde opérationnelle fournisseur, fermée par défaut. Ne confère aucune capacité administrative.';

create table public.commerce_refund_requests (
  id uuid primary key,
  environment text not null check (environment in ('test', 'live')),
  payment_id uuid not null references public.commerce_payments(id) on delete restrict,
  payment_intent_id text not null check (payment_intent_id ~ '^pi_[A-Za-z0-9]+$'),
  charge_id text check (charge_id ~ '^(ch|py)_[A-Za-z0-9]+$'),
  amount_cents integer not null check (amount_cents > 0),
  currency text not null check (currency ~ '^[a-z]{3}$'),
  reason_code text not null check (reason_code ~ '^[a-z0-9_]{1,64}$'),
  provider_reason text check (provider_reason in ('duplicate', 'fraudulent', 'requested_by_customer')),
  state text not null check (state in (
    'prepared', 'submitting', 'unknown', 'provider_pending',
    'succeeded', 'failed', 'canceled', 'intervention'
  )),
  idempotency_key text not null,
  preview_revision text not null check (preview_revision ~ '^[a-f0-9]{32}$'),
  replay_until timestamptz not null,
  provider_refund_id text check (provider_refund_id ~ '^(re|pyr)_[A-Za-z0-9]+$'),
  requested_by uuid not null,
  submitted_by uuid,
  attempts integer not null default 0 check (attempts >= 0),
  last_error_code text check (last_error_code ~ '^[a-z0-9_]{1,64}$'),
  next_reconcile_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_at timestamptz,
  completed_at timestamptz,
  constraint commerce_refund_requests_payment_proof unique (environment, id, payment_id),
  constraint commerce_refund_requests_provider_unique unique (environment, provider_refund_id),
  constraint commerce_refund_requests_idempotency_unique unique (idempotency_key),
  constraint commerce_refund_requests_idempotency_format check (idempotency_key = 'heritage-refund:' || id::text),
  constraint commerce_refund_requests_terminal check (
    (state in ('succeeded', 'failed', 'canceled')) = (completed_at is not null)
  )
);

alter table public.commerce_refund_requests enable row level security;
revoke all on table public.commerce_refund_requests from public, anon, authenticated, service_role;
create index commerce_refund_requests_due
  on public.commerce_refund_requests (environment, next_reconcile_at, id)
  where state in ('submitting', 'unknown', 'provider_pending');
create index commerce_refund_requests_payment
  on public.commerce_refund_requests (payment_id, created_at, id);

comment on table public.commerce_refund_requests is
  '10-C.4-B. Intention durable et réservation financière. Aucun effet sur les droits. Jamais supprimée.';

create table public.commerce_refund_request_events (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.commerce_refund_requests(id) on delete restrict,
  from_state text,
  to_state text not null,
  cause text not null check (cause ~ '^[a-z0-9_.:-]{1,128}$'),
  actor_auth_user_id uuid,
  created_at timestamptz not null default clock_timestamp(),
  constraint commerce_refund_request_events_change check (from_state is null or from_state <> to_state)
);
alter table public.commerce_refund_request_events enable row level security;
revoke all on table public.commerce_refund_request_events from public, anon, authenticated, service_role;
create index commerce_refund_request_events_request on public.commerce_refund_request_events (request_id, id);
create trigger commerce_refund_request_events_append_only
before update or delete on public.commerce_refund_request_events
for each row execute function public.guard_commerce_append_only_v1();
create trigger commerce_refund_request_events_no_truncate
before truncate on public.commerce_refund_request_events
for each statement execute function public.guard_commerce_append_only_v1();

create function public.guard_commerce_refund_request_v1()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'commerce refund requests are never deleted' using errcode = '23514';
  end if;
  if new.id is distinct from old.id or new.environment is distinct from old.environment
     or new.payment_id is distinct from old.payment_id
     or new.payment_intent_id is distinct from old.payment_intent_id
     or new.amount_cents is distinct from old.amount_cents or new.currency is distinct from old.currency
     or new.reason_code is distinct from old.reason_code or new.provider_reason is distinct from old.provider_reason
     or new.idempotency_key is distinct from old.idempotency_key
     or new.preview_revision is distinct from old.preview_revision
     or new.replay_until is distinct from old.replay_until
     or new.requested_by is distinct from old.requested_by
     or new.created_at is distinct from old.created_at
     or (old.charge_id is not null and new.charge_id is distinct from old.charge_id)
     or (old.provider_refund_id is not null and new.provider_refund_id is distinct from old.provider_refund_id) then
    raise exception 'commerce refund request proof is immutable' using errcode = '23514';
  end if;
  if old.state in ('failed', 'canceled') and new.state is distinct from old.state then
    raise exception 'commerce refund request is terminal' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_commerce_refund_request_v1() from public, anon, authenticated, service_role;
create trigger commerce_refund_requests_guard
before update or delete on public.commerce_refund_requests
for each row execute function public.guard_commerce_refund_request_v1();
create trigger commerce_refund_requests_no_truncate
before truncate on public.commerce_refund_requests
for each statement execute function public.guard_commerce_append_only_v1();

-- Le montant réservé exclut une demande déjà représentée dans le registre
-- financier : la même somme n'est jamais comptée comme objet + réservation.
create function public.commerce_refund_reserved_v1(p_payment_id uuid, p_except uuid default null)
returns bigint language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(r.amount_cents), 0)::bigint
  from public.commerce_refund_requests r
  where r.payment_id = p_payment_id and r.id is distinct from p_except
    and r.state in ('prepared', 'submitting', 'unknown', 'provider_pending', 'intervention')
    and (r.provider_refund_id is null or not exists (
      select 1 from public.commerce_financial_objects f
      where f.payment_id = r.payment_id and f.object_kind = 'refund'
        and f.stripe_object_id = r.provider_refund_id
        and f.amount_cents = r.amount_cents and f.currency = r.currency
        and f.status in ('pending', 'requires_action', 'succeeded')
    ));
$$;
revoke all on function public.commerce_refund_reserved_v1(uuid, uuid) from public, anon, authenticated, service_role;

create function public.commerce_refund_dispute_blocking_v1(p_payment_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.commerce_financial_objects f
    where f.payment_id = p_payment_id and f.object_kind = 'dispute'
      and f.status in ('warning_needs_response', 'warning_under_review', 'needs_response', 'under_review',
                       'appeal_needs_response', 'appeal_under_review', 'lost')
  );
$$;
revoke all on function public.commerce_refund_dispute_blocking_v1(uuid) from public, anon, authenticated, service_role;

create function public.commerce_refund_revision_v1(p public.commerce_payments, p_reserved bigint, p_dispute boolean)
returns text language sql immutable set search_path = ''
as $$
  select md5(concat_ws('|', (p).id, (p).amount_cents, (p).currency, (p).amount_refunded,
                        (p).amount_refund_pending, p_reserved, p_dispute, (p).updated_at));
$$;
revoke all on function public.commerce_refund_revision_v1(public.commerce_payments, bigint, boolean)
from public, anon, authenticated, service_role;

create function public.preview_commerce_refund_v1(p_environment text, p_payment_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  p public.commerce_payments%rowtype;
  v_reserved bigint;
  v_dispute boolean;
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_payment_id is null then raise exception 'invalid payment' using errcode = '22023'; end if;
  select * into p from public.commerce_payments x
   where x.id = p_payment_id and x.environment = p_environment for share;
  if not found then return '{"outcome":"not_found"}'; end if;
  v_reserved := public.commerce_refund_reserved_v1(p.id, null);
  v_dispute := public.commerce_refund_dispute_blocking_v1(p.id);
  return jsonb_build_object(
    'outcome','ok','payment_id',p.id,'payment_intent_id',p.payment_intent_id,'charge_id',null,
    'role',p.role,'amount_cents',p.amount_cents,'currency',p.currency,
    'refunded_cents',p.amount_refunded,'pending_cents',p.amount_refund_pending,
    'reserved_cents',v_reserved,
    'available_cents',greatest(0, p.amount_cents - p.amount_refunded - p.amount_refund_pending - v_reserved),
    'dispute_blocking',v_dispute,
    'revision',public.commerce_refund_revision_v1(p,v_reserved,v_dispute));
end;
$$;
revoke all on function public.preview_commerce_refund_v1(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.preview_commerce_refund_v1(text, uuid) to service_role;

create function public.commerce_refund_request_json_v1(r public.commerce_refund_requests)
returns jsonb language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'request_id',(r).id,'payment_id',(r).payment_id,'payment_intent_id',(r).payment_intent_id,
    'charge_id',(r).charge_id,'amount_cents',(r).amount_cents,'currency',(r).currency,
    'reason_code',(r).reason_code,'provider_reason',(r).provider_reason,'state',(r).state,
    'idempotency_key',(r).idempotency_key,'replay_until',(r).replay_until,
    'submission_lease_until',(r).next_reconcile_at,
    'provider_refund_id',(r).provider_refund_id,'attempts',(r).attempts,
    'last_error_code',(r).last_error_code);
$$;
revoke all on function public.commerce_refund_request_json_v1(public.commerce_refund_requests)
from public, anon, authenticated, service_role;

create function public.prepare_commerce_refund_v1(
  p_environment text, p_request_id uuid, p_payment_id uuid, p_amount_cents integer,
  p_reason_code text, p_provider_reason text, p_preview_revision text, p_actor uuid
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  s public.commerce_settings%rowtype;
  p public.commerce_payments%rowtype;
  r public.commerce_refund_requests%rowtype;
  v_reserved bigint;
  v_dispute boolean;
  v_revision text;
  v_available bigint;
begin
  s := public.commerce_require_environment_v1(p_environment);
  if p_request_id is null or p_payment_id is null or p_actor is null
     or p_amount_cents is null or p_amount_cents <= 0
     or p_reason_code !~ '^[a-z0-9_]{1,64}$'
     or (p_provider_reason is not null and p_provider_reason not in ('duplicate','fraudulent','requested_by_customer'))
     or p_preview_revision !~ '^[a-f0-9]{32}$' then
    raise exception 'invalid refund preparation' using errcode = '22023';
  end if;
  select * into r from public.commerce_refund_requests x where x.id = p_request_id;
  if found then
    if r.environment <> p_environment or r.payment_id <> p_payment_id or r.amount_cents <> p_amount_cents
       or r.reason_code <> p_reason_code or r.provider_reason is distinct from p_provider_reason
       or r.requested_by <> p_actor then
      raise exception 'refund request id reused with different parameters' using errcode = '22023';
    end if;
    return jsonb_build_object('outcome','duplicate','request',public.commerce_refund_request_json_v1(r));
  end if;
  select * into p from public.commerce_payments x
   where x.id = p_payment_id and x.environment = p_environment for update;
  if not found then return '{"outcome":"blocked"}'; end if;
  -- Même UUID concurrent : le verrou paiement sérialise, puis ce second
  -- contrôle rend la demande existante au lieu de laisser l'unicité lever.
  select * into r from public.commerce_refund_requests x where x.id = p_request_id;
  if found then
    if r.environment <> p_environment or r.payment_id <> p_payment_id or r.amount_cents <> p_amount_cents
       or r.reason_code <> p_reason_code or r.provider_reason is distinct from p_provider_reason
       or r.requested_by <> p_actor then
      raise exception 'refund request id reused with different parameters' using errcode = '22023';
    end if;
    return jsonb_build_object('outcome','duplicate','request',public.commerce_refund_request_json_v1(r));
  end if;
  v_reserved := public.commerce_refund_reserved_v1(p.id, null);
  v_dispute := public.commerce_refund_dispute_blocking_v1(p.id);
  v_revision := public.commerce_refund_revision_v1(p,v_reserved,v_dispute);
  v_available := greatest(0, p.amount_cents - p.amount_refunded - p.amount_refund_pending - v_reserved);
  if v_revision <> p_preview_revision then return '{"outcome":"stale"}'; end if;
  if v_dispute or exists (select 1 from public.commerce_incidents i
    where i.payment_id = p.id and i.state in ('open','awaiting_po') and i.incident_type = 'financial_mismatch') then
    return '{"outcome":"blocked"}';
  end if;
  if p_amount_cents > v_available then return '{"outcome":"insufficient"}'; end if;
  insert into public.commerce_refund_requests
    (id,environment,payment_id,payment_intent_id,amount_cents,currency,reason_code,provider_reason,
     state,idempotency_key,preview_revision,replay_until,requested_by)
  values
    (p_request_id,p_environment,p.id,p.payment_intent_id,p_amount_cents,p.currency,p_reason_code,p_provider_reason,
     'prepared','heritage-refund:'||p_request_id::text,p_preview_revision,
     clock_timestamp()+s.refund_idempotency_retention-s.refund_idempotency_safety_margin,p_actor)
  returning * into r;
  insert into public.commerce_refund_request_events(request_id,from_state,to_state,cause,actor_auth_user_id)
  values(r.id,null,'prepared','admin_prepared',p_actor);
  insert into public.admin_audit_events(admin_auth_user_id,action,target_type,target_id,context)
  values(p_actor,'commerce.refund_prepared','commerce_refund_request',r.id,
         jsonb_build_object('payment_id',p.id,'amount_cents',p_amount_cents,'currency',p.currency,
                            'reason_code',p_reason_code,'environment',p_environment));
  return jsonb_build_object('outcome','prepared','request',public.commerce_refund_request_json_v1(r));
end;
$$;
revoke all on function public.prepare_commerce_refund_v1(text,uuid,uuid,integer,text,text,text,uuid)
from public, anon, authenticated, service_role;
grant execute on function public.prepare_commerce_refund_v1(text,uuid,uuid,integer,text,text,text,uuid) to service_role;

create function public.read_commerce_refund_request_v1(p_environment text, p_request_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare r public.commerce_refund_requests%rowtype;
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_request_id is null then raise exception 'invalid refund request' using errcode='22023'; end if;
  select * into r from public.commerce_refund_requests x where x.id=p_request_id and x.environment=p_environment;
  if not found then return '{"outcome":"not_found"}'; end if;
  return jsonb_build_object('outcome','found','request',public.commerce_refund_request_json_v1(r));
end;
$$;
revoke all on function public.read_commerce_refund_request_v1(text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_commerce_refund_request_v1(text,uuid) to service_role;

create function public.begin_commerce_refund_submission_v1(
  p_environment text,p_request_id uuid,p_actor uuid,p_expected_attempts integer default 0)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  s public.commerce_settings%rowtype;
  r public.commerce_refund_requests%rowtype;
  p public.commerce_payments%rowtype;
  v_payment_id uuid;
  v_reserved bigint;
begin
  s:=public.commerce_require_environment_v1(p_environment);
  if p_request_id is null or p_actor is null or p_expected_attempts is null or p_expected_attempts<0 then
    raise exception 'invalid refund submission' using errcode='22023';
  end if;
  if not s.refunds_enabled then return '{"outcome":"guard_closed"}'; end if;
  -- Verrouille toujours le paiement avant la demande. Ce second filet est
  -- volontairement placé au plus près de l'émission fournisseur : un refund
  -- externe observé après la préparation réduit donc la réserve disponible.
  select x.payment_id into v_payment_id from public.commerce_refund_requests x
   where x.id=p_request_id and x.environment=p_environment;
  if not found then return '{"outcome":"not_found"}'; end if;
  select * into p from public.commerce_payments x
   where x.id=v_payment_id and x.environment=p_environment for update;
  if not found then return '{"outcome":"not_found"}'; end if;
  select * into r from public.commerce_refund_requests x where x.id=p_request_id and x.environment=p_environment for update;
  if not found then return '{"outcome":"not_found"}'; end if;
  if r.attempts<>p_expected_attempts or r.provider_refund_id is not null or
     clock_timestamp()>=r.replay_until or
     (r.attempts=0 and r.state<>'prepared') or
     (r.attempts>0 and (
       r.state not in ('submitting','unknown','provider_pending')
       or (r.state='submitting' and clock_timestamp()<r.next_reconcile_at)
     )) then
    return '{"outcome":"not_submittable"}';
  end if;
  v_reserved:=public.commerce_refund_reserved_v1(p.id,r.id);
  if public.commerce_refund_dispute_blocking_v1(p.id)
     or exists (select 1 from public.commerce_incidents i where i.payment_id=p.id
                and i.state in ('open','awaiting_po') and i.incident_type='financial_mismatch')
     or p.amount_refunded+p.amount_refund_pending+v_reserved+r.amount_cents>p.amount_cents then
    return '{"outcome":"not_submittable"}';
  end if;
  if r.state is distinct from 'submitting' then
    insert into public.commerce_refund_request_events(request_id,from_state,to_state,cause,actor_auth_user_id)
    values(r.id,r.state,'submitting','provider_submission',p_actor);
  end if;
  update public.commerce_refund_requests set state='submitting',submitted_by=p_actor,
    submitted_at=coalesce(submitted_at,clock_timestamp()),
    attempts=attempts+1,
    next_reconcile_at=clock_timestamp()+interval '5 minutes',updated_at=clock_timestamp()
  where id=r.id returning * into r;
  insert into public.admin_audit_events(admin_auth_user_id,action,target_type,target_id,context)
  values(p_actor,'commerce.refund_submission_begun','commerce_refund_request',r.id,
         jsonb_build_object('payment_id',r.payment_id,'amount_cents',r.amount_cents,
                            'currency',r.currency,'environment',p_environment,'attempt',r.attempts));
  return jsonb_build_object('outcome','ready','request',public.commerce_refund_request_json_v1(r));
end;
$$;
revoke all on function public.begin_commerce_refund_submission_v1(text,uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.begin_commerce_refund_submission_v1(text,uuid,uuid,integer) to service_role;

create function public.record_commerce_refund_provider_v1(
  p_environment text,p_request_id uuid,p_provider_refund_id text,p_charge_id text,p_expected_attempts integer)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare r public.commerce_refund_requests%rowtype; v_to text;
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_request_id is null or p_provider_refund_id is null or p_provider_refund_id !~ '^(re|pyr)_[A-Za-z0-9]+$'
     or (p_charge_id is not null and p_charge_id !~ '^(ch|py)_[A-Za-z0-9]+$')
     or p_expected_attempts is null or p_expected_attempts<0 then
    raise exception 'invalid refund provider observation' using errcode='22023';
  end if;
  select * into r from public.commerce_refund_requests x where x.id=p_request_id and x.environment=p_environment for update;
  if not found then raise exception 'unknown refund request' using errcode='22023'; end if;
  if r.attempts<>p_expected_attempts then
    return jsonb_build_object('outcome','superseded','request',public.commerce_refund_request_json_v1(r));
  end if;
  if r.provider_refund_id is not null and r.provider_refund_id<>p_provider_refund_id then
    raise exception 'refund provider reference mismatch' using errcode='22023';
  end if;
  if r.state in ('succeeded','failed','canceled') then
    return jsonb_build_object('outcome','terminal','request',public.commerce_refund_request_json_v1(r));
  end if;
  if r.provider_refund_id is not null then
    return jsonb_build_object('outcome','known','request',public.commerce_refund_request_json_v1(r));
  end if;
  v_to:='provider_pending';
  if r.state is distinct from v_to then
    insert into public.commerce_refund_request_events(request_id,from_state,to_state,cause)
    values(r.id,r.state,v_to,'provider_reference_recorded');
  end if;
  update public.commerce_refund_requests set provider_refund_id=p_provider_refund_id,
    charge_id=coalesce(charge_id,p_charge_id),state=v_to,last_error_code=null,
    next_reconcile_at=clock_timestamp()+interval '5 minutes',updated_at=clock_timestamp()
  where id=r.id returning * into r;
  return jsonb_build_object('outcome','recorded','request',public.commerce_refund_request_json_v1(r));
end;
$$;
revoke all on function public.record_commerce_refund_provider_v1(text,uuid,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.record_commerce_refund_provider_v1(text,uuid,text,text,integer) to service_role;

create function public.complete_commerce_refund_observation_v1(
  p_environment text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare r public.commerce_refund_requests%rowtype; v_status text; v_to text; v_now timestamptz:=clock_timestamp();
begin
  perform public.commerce_require_environment_v1(p_environment);
  select * into r from public.commerce_refund_requests x where x.id=p_request_id and x.environment=p_environment for update;
  if not found or r.provider_refund_id is null then raise exception 'refund provider reference absent' using errcode='22023'; end if;
  select f.status into v_status from public.commerce_financial_objects f
   where f.environment=p_environment and f.payment_id=r.payment_id and f.object_kind='refund'
     and f.stripe_object_id=r.provider_refund_id and f.amount_cents=r.amount_cents and f.currency=r.currency
   for share;
  if not found then
    raise exception 'refund financial observation absent' using errcode='55000';
  end if;
  v_to:=case when v_status in ('pending','requires_action') then 'provider_pending' else v_status end;
  if r.state=v_to or (r.state='succeeded' and v_to='provider_pending') then
    return jsonb_build_object('outcome','unchanged','request',public.commerce_refund_request_json_v1(r));
  end if;
  if r.state is distinct from v_to then
    insert into public.commerce_refund_request_events(request_id,from_state,to_state,cause)
    values(r.id,r.state,v_to,'financial_object_observed');
  end if;
  update public.commerce_refund_requests set state=v_to,last_error_code=null,updated_at=v_now,
    completed_at=case when v_to in ('succeeded','failed','canceled') then v_now else null end,
    next_reconcile_at=case when v_to='provider_pending' then v_now+interval '15 minutes' else next_reconcile_at end
  where id=r.id returning * into r;
  return jsonb_build_object('outcome','completed','request',public.commerce_refund_request_json_v1(r));
end;
$$;
revoke all on function public.complete_commerce_refund_observation_v1(text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.complete_commerce_refund_observation_v1(text,uuid) to service_role;

create function public.record_commerce_refund_attempt_v1(
  p_environment text,p_request_id uuid,p_state text,p_error_code text,p_expected_attempts integer,p_expected_state text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare r public.commerce_refund_requests%rowtype; v_now timestamptz:=clock_timestamp();
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_state is null or p_state not in ('unknown','provider_pending','failed','intervention')
     or p_error_code is null or p_error_code !~ '^[a-z0-9_]{1,64}$'
     or p_expected_attempts is null or p_expected_attempts<0 or p_expected_state is null
     then raise exception 'invalid refund attempt' using errcode='22023'; end if;
  select * into r from public.commerce_refund_requests x where x.id=p_request_id and x.environment=p_environment for update;
  if not found then raise exception 'unknown refund request' using errcode='22023'; end if;
  if r.state in ('succeeded','failed','canceled') then
    return jsonb_build_object('outcome','terminal','request',public.commerce_refund_request_json_v1(r));
  end if;
  if r.attempts<>p_expected_attempts or r.state<>p_expected_state or r.provider_refund_id is not null or
     (p_state<>'intervention' and r.state<>'submitting') or (p_state='failed' and r.attempts<>1) then
    return jsonb_build_object('outcome','superseded','request',public.commerce_refund_request_json_v1(r));
  end if;
  if r.state is distinct from p_state then
    insert into public.commerce_refund_request_events(request_id,from_state,to_state,cause)
    values(r.id,r.state,p_state,p_error_code);
  end if;
  update public.commerce_refund_requests set state=p_state,last_error_code=p_error_code,updated_at=v_now,
    completed_at=case when p_state='failed' then v_now else null end,
    next_reconcile_at=case when p_state in ('unknown','provider_pending') then v_now+interval '5 minutes' else next_reconcile_at end
  where id=r.id returning * into r;
  return jsonb_build_object('outcome','recorded','request',public.commerce_refund_request_json_v1(r));
end;
$$;
revoke all on function public.record_commerce_refund_attempt_v1(text,uuid,text,text,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.record_commerce_refund_attempt_v1(text,uuid,text,text,integer,text) to service_role;

notify pgrst, 'reload schema';
commit;
